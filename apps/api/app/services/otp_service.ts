import hash from "@adonisjs/core/services/hash";
import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";
import { randomInt } from "node:crypto";

import OtpCode from "#models/otp_code";
import { messagingService } from "#services/messaging/messaging_service";
import { normalizeIranianMobile, toLatinDigits } from "#services/messaging/phone";
import { currentTenantId } from "#services/tenant_context";

const OTP_TTL_MINUTES = 5;

/**
 * Abuse limits. Both live in the limiter store (Redis in dev/prod), *outside* the request
 * transaction, so a 4xx rollback cannot erase them:
 * - `REQUESTS_*`: codes issued per identifier (protects shoppers from SMS bombing and the shop's
 *   credit from drain).
 * - `FAILURES_*`: wrong codes per identifier across every code issued; tripping it locks the
 *   identifier (verify AND request) for `LOCKOUT`.
 */
export const otpLimits = {
    /** Wrong guesses allowed against one issued code (persisted on the row). */
    maxAttemptsPerCode: 5,
    requestsPerWindow: 3,
    requestWindow: "10 minutes",
    failuresBeforeLockout: 10,
    failureWindow: "15 minutes",
    lockout: "15 minutes",
};

export type OtpChannel = "sms" | "email";
export type OtpPurpose = "login" | "verify";

export class OtpThrottledError extends Error {
    constructor(
        readonly code: "E_OTP_RATE_LIMITED" | "E_OTP_LOCKED",
        readonly retryAfterSeconds: number,
    ) {
        super(code === "E_OTP_LOCKED" ? "Too many wrong codes. Try again later." : "Too many codes requested. Try again later.");
        this.name = "OtpThrottledError";
    }
}

/** 6-digit numeric code, cryptographically random, zero-padded. */
function generateCode(): string {
    return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** Stable limiter subject: the normalised mobile for phones, the lowercased address for emails. */
function subject(identifier: string): string {
    const trimmed = identifier.trim();
    if (trimmed.includes("@")) return trimmed.toLowerCase();
    return normalizeIranianMobile(trimmed) ?? toLatinDigits(trimmed);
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

function keys(identifier: string) {
    const tenantId = String(currentTenantId());
    const who = subject(identifier);
    return { request: `otp:req:${tenantId}:${who}`, failure: `otp:fail:${tenantId}:${who}` };
}

/**
 * Phone/email OTP. All operations are tenant-scoped — `OtpCode` carries `tenant_id` (stamped by the
 * TenantScoped mixin) and rides the request transaction, so codes from tenant A are invisible to
 * tenant B. Only the hash of the code is stored; the plaintext travels only inside the messaging
 * engine's encrypted outbox row and the outbound SMS/email — it is never logged.
 */
export const otpService = {
    /**
     * Issue an OTP for `identifier` on `channel`. Succeeds identically for unknown identifiers (no
     * enumeration). Throws {@link OtpThrottledError} when the identifier is locked or has requested
     * too many codes in the window.
     *
     * `deliver: false` runs the same lock and budget checks (so the answer and the 429s are the
     * same) but stores and sends nothing: the admin audience uses it for a phone that owns no
     * account, where a code could never be redeemed. It still pays for one code hash, the slow step,
     * and throws it away, so the two branches differ only by the row insert and the outbox enqueue
     * (a few milliseconds of database work, inside ordinary network jitter) instead of by the hash.
     */
    async request(
        identifier: string,
        channel: OtpChannel,
        purpose: OtpPurpose = "login",
        options: { deliver?: boolean } = {},
    ): Promise<{ expiresIn: number }> {
        const k = keys(identifier);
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
        if (options.deliver === false) {
            await hash.make(generateCode());
            return { expiresIn: OTP_TTL_MINUTES * 60 };
        }

        const code = generateCode();
        const otp = new OtpCode();
        otp.identifier = identifier;
        otp.channel = channel;
        otp.purpose = purpose;
        otp.codeHash = await hash.make(code);
        otp.expiresAt = DateTime.utc().plus({ minutes: OTP_TTL_MINUTES });
        otp.attempts = 0;
        await otp.save();

        await messagingService.enqueue({
            type: "otp",
            channels: [channel],
            to: channel === "sms" ? { phone: identifier } : { email: identifier },
            params: { ttl_minutes: OTP_TTL_MINUTES },
            secret: { code },
            idempotencyKey: `otp:${otp.id}`,
        });

        return { expiresIn: OTP_TTL_MINUTES * 60 };
    },

    /**
     * Verify `code` against the most recent unconsumed, unexpired OTP for `identifier`, consuming it
     * on success. Returns `false` for any mismatch so the controller can answer uniformly; throws
     * {@link OtpThrottledError} while the identifier is locked out.
     *
     * The per-code attempt counter is incremented on the **admin connection** (committed
     * immediately): the request transaction is rolled back on the 422 a wrong code produces, which
     * previously erased the increment and made the per-code attempt cap unenforceable.
     */
    async verify(identifier: string, code: string, purpose: OtpPurpose = "login"): Promise<boolean> {
        const k = keys(identifier);
        const failures = failureBucket();
        if (await failures.isBlocked(k.failure)) {
            throw new OtpThrottledError("E_OTP_LOCKED", await failures.availableIn(k.failure));
        }

        const otp = await OtpCode.query()
            .where("identifier", identifier)
            .where("purpose", purpose)
            .whereNull("consumed_at")
            .where("expires_at", ">", DateTime.utc().toSQL()!)
            .orderBy("id", "desc")
            .first();

        /** Count the failure; the one that spends the budget locks the identifier for `lockout`. */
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

        if (!otp) return fail();

        const result = (await db
            .connection("postgres_admin")
            .rawQuery("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ? AND tenant_id = ? RETURNING attempts", [
                Number(otp.id),
                Number(otp.tenantId),
            ])) as { rows: Array<{ attempts: number }> };
        const attempts = Number(result.rows[0]?.attempts ?? otp.attempts + 1);
        if (attempts > otpLimits.maxAttemptsPerCode) return fail();

        const valid = await hash.verify(otp.codeHash, toLatinDigits(code));
        if (!valid) return fail();

        otp.attempts = attempts;
        otp.consumedAt = DateTime.utc();
        await otp.save();
        await failures.delete(k.failure);
        return true;
    },
};
