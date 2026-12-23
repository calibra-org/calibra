import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

import type { AccountOtpPurpose } from "#models/account_otp_code";
import { toLatinDigits } from "#services/messaging/phone";
import { OtpThrottledError, otpLimits } from "#services/otp_service";
import { staffTestCode } from "#services/platform/signup_config";
import env from "#start/env";

type Id = bigint | number | string;

/**
 * Seconds a code lives, per purpose (`docs/multi-workspace.md` §3.3, §5.1: contact changes 15
 * minutes; a re-auth code lives as long as the proof it buys, §4.2).
 */
export const ACCOUNT_OTP_TTL_SECONDS: Record<AccountOtpPurpose, number> = {
    login: 300,
    phone_change: 900,
    email_change: 900,
    reauth: 300,
};

/** Wrong guesses one code survives (the row's `attempts`). */
export const ACCOUNT_OTP_MAX_ATTEMPTS = otpLimits.maxAttemptsPerCode;

export interface AccountCodeTarget {
    purpose: AccountOtpPurpose;
    channel: "sms" | "email";
    /** Normalised phone (`09…`) or lowercased email. */
    destination: string;
    /** `null` for login codes, the account for contact changes and re-auth (the table's CHECK). */
    accountId: Id | null;
}

function admin() {
    return db.connection("postgres_admin");
}

function generateCode(): string {
    return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** `HMAC-SHA256(APP_KEY, purpose:destination:code)`, hex: the stored `code_hash`. */
export function accountCodeHash(purpose: AccountOtpPurpose, destination: string, code: string): string {
    return createHmac("sha256", env.get("APP_KEY")).update(`${purpose}:${destination}:${code}`).digest("hex");
}

function sameHash(a: string, b: string): boolean {
    const left = Buffer.from(a, "hex");
    const right = Buffer.from(b, "hex");
    return left.length === right.length && timingSafeEqual(left, right);
}

/** Limiter keys are global per destination (no tenant): `acct_otp:{req|fail}:<purpose>:<destination>`. */
function keys(purpose: AccountOtpPurpose, destination: string) {
    return { request: `acct_otp:req:${purpose}:${destination}`, failure: `acct_otp:fail:${purpose}:${destination}` };
}

function requestBucket() {
    return limiter.use({ requests: otpLimits.requestsPerWindow, duration: otpLimits.requestWindow });
}

function failureBucket() {
    return limiter.use({
        requests: otpLimits.failuresBeforeLockout,
        duration: otpLimits.failureWindow,
        blockDuration: otpLimits.lockout,
    });
}

/**
 * One-time codes for global staff accounts (`account_otp_codes`, §3.3): phone login, the proof of
 * a new email or phone, and the SMS re-auth proof (§4.2). The shopper OTP rules lifted to a tenant-less table: 3 codes per destination
 * per 10 minutes, 5 guesses per code (an atomic `attempts` bump on `postgres_admin`, so a rolled back
 * request cannot erase it), and 10 wrong codes lock the destination for 15 minutes. Codes are stored
 * as an HMAC and compared in constant time; only the destination's newest live code counts. A staging
 * test phone gets its fixed code ({@link staffTestCode}) under exactly the same rules.
 */
export const AccountOtpService = {
    /**
     * Spends one request from the destination's budget and, when `store` is true, writes a fresh code
     * (older live codes for the same purpose and destination are burned). Returns the plaintext code
     * for the caller to deliver, or `null` when nothing was stored. Throws {@link OtpThrottledError}.
     */
    async issue(
        target: AccountCodeTarget,
        options: { store?: boolean } = {},
    ): Promise<{ code: string | null; expiresIn: number }> {
        const ttl = ACCOUNT_OTP_TTL_SECONDS[target.purpose];
        const k = keys(target.purpose, target.destination);
        const failures = failureBucket();
        if (await failures.isBlocked(k.failure)) {
            throw new OtpThrottledError("E_OTP_LOCKED", await failures.availableIn(k.failure));
        }
        const requests = requestBucket();
        try {
            await requests.consume(k.request);
        } catch {
            throw new OtpThrottledError("E_OTP_RATE_LIMITED", await requests.availableIn(k.request));
        }
        const code = (target.channel === "sms" ? staffTestCode(target.destination) : null) ?? generateCode();
        const hash = accountCodeHash(target.purpose, target.destination, code);
        if (options.store === false) return { code: null, expiresIn: ttl };

        const now = DateTime.utc();
        await admin().transaction(async (trx) => {
            const burn = trx
                .from("account_otp_codes")
                .where("purpose", target.purpose)
                .where("destination", target.destination)
                .whereNull("consumed_at");
            if (target.accountId === null) burn.whereNull("account_id");
            else burn.where("account_id", String(target.accountId));
            await burn.update({ consumed_at: now.toJSDate() });
            await trx.table("account_otp_codes").insert({
                account_id: target.accountId === null ? null : String(target.accountId),
                channel: target.channel,
                destination: target.destination,
                code_hash: hash,
                purpose: target.purpose,
                attempts: 0,
                expires_at: now.plus({ seconds: ttl }).toJSDate(),
                created_at: now.toJSDate(),
            });
        });
        return { code, expiresIn: ttl };
    },

    /**
     * Checks `code` against the destination's newest live code for the purpose (and account, for a
     * contact change) and consumes it on success. Every miss spends one failure; the one that spends the
     * budget locks the destination. Returns `false` for any mismatch; throws {@link OtpThrottledError}
     * while locked.
     */
    async verify(target: Omit<AccountCodeTarget, "channel">, code: string): Promise<boolean> {
        const k = keys(target.purpose, target.destination);
        const failures = failureBucket();
        if (await failures.isBlocked(k.failure)) {
            throw new OtpThrottledError("E_OTP_LOCKED", await failures.availableIn(k.failure));
        }
        const fail = async (): Promise<false> => {
            let exhausted = false;
            try {
                exhausted = (await failures.consume(k.failure)).remaining === 0;
            } catch {
                exhausted = true;
            }
            if (exhausted) await failures.block(k.failure, otpLimits.lockout);
            return false;
        };

        const query = admin()
            .from("account_otp_codes")
            .where("purpose", target.purpose)
            .where("destination", target.destination)
            .whereNull("consumed_at")
            .where("expires_at", ">", DateTime.utc().toJSDate())
            .orderBy("id", "desc")
            .select("id", "code_hash");
        if (target.accountId === null) query.whereNull("account_id");
        else query.where("account_id", String(target.accountId));
        const row = (await query.first()) as { id: number | string; code_hash: string } | null;
        if (!row) return fail();

        const bumped = (await admin().rawQuery(
            "UPDATE account_otp_codes SET attempts = attempts + 1 WHERE id = ? AND attempts < ? RETURNING attempts",
            [String(row.id), ACCOUNT_OTP_MAX_ATTEMPTS],
        )) as { rows: Array<{ attempts: number }> };
        if (bumped.rows.length === 0) return fail();

        const normalized = toLatinDigits(String(code ?? "").trim());
        if (!sameHash(row.code_hash, accountCodeHash(target.purpose, target.destination, normalized))) return fail();

        const consumed = (await admin().rawQuery(
            "UPDATE account_otp_codes SET consumed_at = now() WHERE id = ? AND consumed_at IS NULL RETURNING id",
            [String(row.id)],
        )) as { rows: unknown[] };
        if (consumed.rows.length === 0) return fail();
        await failures.delete(k.failure);
        return true;
    },
};
