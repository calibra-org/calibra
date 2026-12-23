import logger from "@adonisjs/core/services/logger";
import { errors as limiterErrors, type Limiter } from "@adonisjs/limiter";
import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

import { SignupError, signupPaused } from "#exceptions/signup_error";
import { AccountDirectory, type AccountMembership } from "#services/accounts/account_directory";
import type { SmsProvider } from "#services/messaging/contracts";
import { maskRecipient, normalizeIranianMobile, toLatinDigits } from "#services/messaging/phone";
import { smsProvider } from "#services/messaging/sms_registry";
import { recordRateLimitThrottled, recordSignupOtp } from "#services/metrics/domain_metrics";
import { adminShopUrl } from "#services/platform/admin_url";
import { platformDomain } from "#services/platform/domain_suffixes";
import { clientHash, formDropReason } from "#services/platform/public_form";
import { signupConfig } from "#services/platform/signup_config";
import env from "#start/env";
import { signupBuckets, signupSmsBreaker } from "#start/limiter";

/**
 * Phone proof for self-serve signup (PLAN P8.3, design 05 §3.2 E3/E4, §3.5).
 *
 * - A code is 5 digits from `crypto.randomInt`, lives 120 s, and a new one can be asked for after
 *   60 s. It is stored only as `HMAC(APP_KEY, phone + ":" + code)` (a plain sha256 of a 5-digit code
 *   is reversed by enumeration) and compared in constant time.
 * - Only the latest unconsumed, unexpired row of a phone is ever checked. Each guess is one atomic
 *   `UPDATE … SET attempts = attempts + 1 WHERE attempts < 5 RETURNING`, so a row dies at 5, and 10
 *   wrong codes in 15 minutes lock the phone for 15 minutes: about 30 guesses a day against a
 *   100,000 space.
 * - The code goes out synchronously through the platform `smsProvider()` (`SMS_DRIVER` + `SMS_*`),
 *   preferring the provider's template send when `SMS_TEMPLATE_OTP` is set; there is no outbox row
 *   (the outbox is tenant-scoped). The `log` driver is refused (503 `E_SIGNUP_SMS_UNAVAILABLE`): a
 *   code nobody receives must never look like a success. The text's last line is the WebOTP binding
 *   (`@raayti.com #12345`) so Chrome on Android offers one-tap fill.
 * - `SIGNUP_TEST_PHONES` (staging only, see `signupConfig`) answers with the fixed code and sends
 *   nothing.
 * - A verified row mints a single-use `svt_` token (sha256 stored, 20 minutes) that E5 consumes in
 *   the provisioning transaction. Every read and write is on `postgres_admin` (global rows, no RLS).
 */
export const SIGNUP_CODE_TTL_SECONDS = 120;
export const SIGNUP_RESEND_SECONDS = 60;
export const SIGNUP_TOKEN_TTL_MINUTES = 20;
export const SIGNUP_MAX_ATTEMPTS = 5;
export const SIGNUP_TOKEN_PREFIX = "svt_";

function admin() {
    return db.connection("postgres_admin");
}

let providerOverride: SmsProvider | null = null;

/** Test seam: the SMS transport signup codes go out on. Returns a restore function. */
export function setSignupSmsProvider(next: SmsProvider | null): () => void {
    const previous = providerOverride;
    providerOverride = next;
    return () => {
        providerOverride = previous;
    };
}

function signupSmsProvider(): SmsProvider {
    return providerOverride ?? smsProvider();
}

/** `HMAC-SHA256(APP_KEY, phone + ":" + code)`, hex: what `signup_verifications.code_hash` holds. */
export function signupCodeHash(phone: string, code: string): string {
    return createHmac("sha256", env.get("APP_KEY")).update(`${phone}:${code}`).digest("hex");
}

/** sha256 hex of a raw `svt_` token (what `verification_token_hash` holds). */
export function verificationTokenHash(raw: string): string {
    return createHash("sha256").update(raw, "utf8").digest("hex");
}

/** A raw verification token must look like one of ours before it reaches the database. */
export function looksLikeVerificationToken(raw: unknown): raw is string {
    return typeof raw === "string" && raw.length === SIGNUP_TOKEN_PREFIX.length + 43 && /^svt_[A-Za-z0-9_-]+$/.test(raw);
}

function generateCode(): string {
    return String(randomInt(0, 100_000)).padStart(5, "0");
}

/**
 * The SMS text: the code, a do-not-share line, and the WebOTP binding as the last line
 * (`@<host> #<code>`). The host is the marketing apex (`RAAYTI_DOMAIN`, derived from the admin
 * suffix), where the signup page lives. A provider template (`SMS_TEMPLATE_OTP`) must end the same way.
 */
export function signupSmsText(code: string, host = platformDomain()): string {
    return [`کد تأیید رایتی: ${code}`, "این کد را به کسی ندهید.", "", `@${host} #${code}`].join("\n");
}

/** Hands the code to the provider: its template send when it has one and a template is set, else plain text. */
async function deliver(provider: SmsProvider, phone: string, code: string): Promise<string> {
    const text = signupSmsText(code);
    const template = env.get("SMS_TEMPLATE_OTP")?.trim();
    if (template && provider.sendTemplate) {
        return (await provider.sendTemplate({ to: phone, template, tokens: [code], text })).messageId;
    }
    return (await provider.sendText({ to: phone, from: env.get("SMS_FROM") ?? null, text })).messageId;
}

/** Spends one request, or throws the signup 429 with the bucket's wait. */
async function spend(bucket: Limiter, key: string, name: string, code: string): Promise<void> {
    try {
        await bucket.consume(key);
    } catch (error) {
        if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS) {
            recordRateLimitThrottled(name);
            throw new SignupError(429, code, "Too many attempts. Try again later.", {}, error.response.availableIn);
        }
        throw error;
    }
}

/** Spends one request from a per-IP signup bucket; a refusal is 429 `code` + `retry_after`. */
export async function spendSignupBucket(
    name: keyof ReturnType<typeof signupBuckets>,
    ip: string | null | undefined,
    code = "E_SIGNUP_RATE_LIMITED",
): Promise<void> {
    await spend(signupBuckets()[name], `signup:${name}:ip:${ip?.trim() || "unknown"}`, name, code);
}

function failureKey(phone: string): string {
    return `signup:otp:fail:${phone}`;
}

async function assertNotLocked(phone: string): Promise<void> {
    const failures = signupBuckets().failures;
    if (await failures.isBlocked(failureKey(phone))) {
        throw new SignupError(
            429,
            "E_OTP_LOCKED",
            "Too many wrong codes. Try again later.",
            {},
            await failures.availableIn(failureKey(phone)),
        );
    }
}

/** Counts one wrong code; the one that spends the budget locks the phone. Always ends in 422 `E_INVALID_OTP`. */
async function wrongCode(phone: string): Promise<never> {
    const failures = signupBuckets().failures;
    let exhausted = false;
    try {
        exhausted = (await failures.consume(failureKey(phone))).remaining === 0;
    } catch {
        exhausted = true;
    }
    if (exhausted) await failures.block(failureKey(phone), "15 minutes");
    throw new SignupError(422, "E_INVALID_OTP", "Invalid or expired code.", { field: "code" });
}

export function invalidPhone(): SignupError {
    return new SignupError(422, "E_PHONE_INVALID", "Enter an Iranian mobile number.", { field: "phone" });
}

export interface RequestCodeInput {
    phone: string;
    website?: string | null;
    formStartedAt?: number | null;
    ip?: string | null;
}

export interface RequestCodeResult {
    expiresIn: number;
    resendIn: number;
    /** `true` when the request was silently dropped as a bot (nothing stored, nothing sent). */
    dropped: boolean;
}

export interface ExistingShop {
    slug: string;
    name: string;
    admin_url: string;
}

export interface VerifyResult {
    token: string;
    expiresAt: DateTime;
    phone: string;
    existingShops: ExistingShop[];
}

export interface PeekedVerification {
    id: number;
    phone: string;
    tokenConsumed: boolean;
    tokenExpired: boolean;
}

/** The live memberships of the live account that holds this phone **verified**; empty for any other phone. */
export async function membershipsOfPhone(phone: string, client?: QueryClientContract): Promise<AccountMembership[]> {
    const conn = client ?? admin();
    const accountId = await AccountDirectory.verifiedPhoneHolder(phone, conn);
    if (accountId === null) return [];
    const live = await conn.from("accounts").where("id", accountId).whereNull("deactivated_at").select("id").first();
    return live ? AccountDirectory.memberships(accountId, { client: conn }) : [];
}

/**
 * The shops the account holding this phone **verified** belongs to (live memberships on live,
 * non-archived shops), for the "you already have a shop" choice. Only ever shown after the phone
 * proved itself; an account holding the phone unverified has no shops here.
 */
export async function existingShopsFor(phone: string): Promise<ExistingShop[]> {
    const memberships = await membershipsOfPhone(phone);
    return memberships.map(({ shop }) => ({ slug: shop.slug, name: shop.name, admin_url: adminShopUrl(shop.slug) }));
}

export const SignupVerificationService = {
    /**
     * E3. Order: a bot (filled honeypot, or under 2 s after `form_started_at`) gets the normal 200
     * with nothing stored or sent; a non-Iranian number is 422; then the per-IP budget, the phone's
     * wrong-code lock, the per-phone budget (429 `E_SIGNUP_OTP_RATE_LIMITED` + `retry_after`); then
     * the staging test phone, the `log`-driver refusal and the platform breaker; then the send. The
     * answer never depends on whether the phone already owns a shop.
     */
    async requestCode(input: RequestCodeInput): Promise<RequestCodeResult> {
        const answer = { expiresIn: SIGNUP_CODE_TTL_SECONDS, resendIn: SIGNUP_RESEND_SECONDS };
        const drop = formDropReason(input);
        if (drop) {
            recordSignupOtp(drop);
            return { ...answer, dropped: true };
        }

        const phone = normalizeIranianMobile(input.phone);
        if (!phone) throw invalidPhone();

        await spendSignupBucket("signupOtpIp", input.ip, "E_SIGNUP_OTP_RATE_LIMITED");
        await spendSignupBucket("signupOtpIpDay", input.ip, "E_SIGNUP_OTP_RATE_LIMITED");
        await assertNotLocked(phone);
        const buckets = signupBuckets();
        await spend(buckets.otpPhoneMinute, `signup:otp:phone:1m:${phone}`, "signup_otp_phone", "E_SIGNUP_OTP_RATE_LIMITED");
        await spend(buckets.otpPhone10Minutes, `signup:otp:phone:10m:${phone}`, "signup_otp_phone", "E_SIGNUP_OTP_RATE_LIMITED");
        await spend(buckets.otpPhoneDay, `signup:otp:phone:1d:${phone}`, "signup_otp_phone", "E_SIGNUP_OTP_RATE_LIMITED");

        const config = signupConfig();
        const testCode = config.testPhones.get(phone);
        if (testCode) {
            await this.store(phone, testCode, input.ip);
            recordSignupOtp("test_phone");
            logger.info({ phone: maskRecipient(phone) }, "signup code for a staging test phone (no SMS sent)");
            return { ...answer, dropped: false };
        }

        let provider: SmsProvider;
        try {
            provider = signupSmsProvider();
        } catch (error) {
            recordSignupOtp("sms_unavailable");
            logger.error({ err: String(error) }, "signup sms provider could not be built");
            throw smsUnavailable();
        }
        if (provider.metadata.id === "log") {
            recordSignupOtp("sms_unavailable");
            logger.error("signup refused: SMS_DRIVER=log delivers nothing; set a real driver or SIGNUP_TEST_PHONES on staging");
            throw smsUnavailable();
        }

        try {
            await signupSmsBreaker(config.smsHourlyCap).consume("signup:sms:global");
        } catch (error) {
            if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS) {
                recordSignupOtp("breaker");
                recordRateLimitThrottled("signup_sms_breaker");
                logger.error({ cap: config.smsHourlyCap }, "signup SMS breaker open: platform-wide hourly cap reached");
                throw signupPaused(error.response.availableIn);
            }
            throw error;
        }

        const code = generateCode();
        const id = await this.store(phone, code, input.ip);
        try {
            const messageId = await deliver(provider, phone, code);
            recordSignupOtp("sent");
            logger.info({ phone: maskRecipient(phone), messageId }, "signup code sent");
        } catch (error) {
            /** A code nobody received must not stay guessable. */
            await admin().from("signup_verifications").where("id", id).delete();
            recordSignupOtp("sms_failed");
            logger.error({ phone: maskRecipient(phone), err: String(error) }, "signup code send failed");
            throw smsUnavailable();
        }
        return { ...answer, dropped: false };
    },

    /** Stores a fresh code row for `phone` and returns its id. */
    async store(phone: string, code: string, ip?: string | null): Promise<number> {
        const rows = await admin()
            .table("signup_verifications")
            .insert({
                phone,
                code_hash: signupCodeHash(phone, code),
                attempts: 0,
                expires_at: DateTime.utc().plus({ seconds: SIGNUP_CODE_TTL_SECONDS }).toJSDate(),
                ip_hash: clientHash("ip", ip),
            })
            .returning(["id"]);
        return Number(rows[0].id);
    },

    /**
     * E4. Checks `code` against the phone's latest live row only, spending one of its 5 attempts
     * atomically before comparing; a wrong, expired, spent or never-issued code is the same 422
     * `E_INVALID_OTP` and counts toward the phone's lock. Success mints the `svt_` token on the same
     * row (conditionally, so two racing correct guesses cannot both win) and lists the phone's shops.
     */
    async verifyCode(input: { phone: string; code: string; ip?: string | null }): Promise<VerifyResult> {
        const phone = normalizeIranianMobile(input.phone);
        if (!phone) throw invalidPhone();
        await spendSignupBucket("signupVerify", input.ip);
        await assertNotLocked(phone);

        const code = toLatinDigits(input.code.trim());
        const now = DateTime.utc().toJSDate();
        const row = (await admin()
            .from("signup_verifications")
            .where("phone", phone)
            .whereNull("consumed_at")
            .where("expires_at", ">", now)
            .orderBy("id", "desc")
            .select("id", "code_hash")
            .first()) as { id: number | string; code_hash: string } | null;
        if (!row || !/^\d{5}$/.test(code)) return wrongCode(phone);

        const spent = (await admin().rawQuery(
            "UPDATE signup_verifications SET attempts = attempts + 1 WHERE id = ? AND attempts < ? RETURNING attempts",
            [Number(row.id), SIGNUP_MAX_ATTEMPTS],
        )) as { rows: Array<{ attempts: number }> };
        if (spent.rows.length === 0) return wrongCode(phone);

        const expected = Buffer.from(row.code_hash, "hex");
        const given = Buffer.from(signupCodeHash(phone, code), "hex");
        if (expected.length !== given.length || !timingSafeEqual(expected, given)) return wrongCode(phone);

        const token = `${SIGNUP_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
        const expiresAt = DateTime.utc().plus({ minutes: SIGNUP_TOKEN_TTL_MINUTES });
        const minted = await admin()
            .from("signup_verifications")
            .where("id", row.id)
            .whereNull("consumed_at")
            .update({
                consumed_at: new Date(),
                verification_token_hash: verificationTokenHash(token),
                token_expires_at: expiresAt.toJSDate(),
            })
            .returning(["id"]);
        if (minted.length === 0) return wrongCode(phone);

        await signupBuckets().failures.delete(failureKey(phone));
        return { token, expiresAt, phone, existingShops: await existingShopsFor(phone) };
    },

    /** Reads a verification token's row without spending it (E5's pre-checks). Null for an unknown token. */
    async peekToken(raw: unknown): Promise<PeekedVerification | null> {
        if (!looksLikeVerificationToken(raw)) return null;
        const row = (await admin()
            .from("signup_verifications")
            .where("verification_token_hash", verificationTokenHash(raw))
            .select("id", "phone", "token_expires_at", "token_consumed_at")
            .first()) as {
            id: number | string;
            phone: string;
            token_expires_at: Date | null;
            token_consumed_at: Date | null;
        } | null;
        if (!row) return null;
        const expiresAt = row.token_expires_at ? new Date(row.token_expires_at).getTime() : 0;
        return {
            id: Number(row.id),
            phone: row.phone,
            tokenConsumed: row.token_consumed_at !== null,
            tokenExpired: expiresAt <= Date.now(),
        };
    },
};

/** 503 `E_SIGNUP_SMS_UNAVAILABLE`: the provider is down, out of credit, or the driver cannot deliver. */
export function smsUnavailable(): SignupError {
    return new SignupError(503, "E_SIGNUP_SMS_UNAVAILABLE", "We could not send the code right now. Try again in a few minutes.");
}
