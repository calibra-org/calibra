import type { ApiClient } from "@japa/api-client";
import { randomUUID } from "node:crypto";

import {
    SmsProviderError,
    type SmsProvider,
    type SmsProviderMetadata,
    type SmsSendResult,
    type SmsTextRequest,
} from "#services/messaging/contracts";
import { setSignupSmsProvider } from "#services/platform/signup_verification_service";
import env from "#start/env";
import { admin } from "#tests/helpers/platform";

/**
 * Fixtures for the self-serve signup specs: a fake SMS transport that records every text (and can
 * fail on demand), the signup env switches, and a one-call "verified phone" helper.
 */
export class FakeSignupSms implements SmsProvider {
    readonly metadata: SmsProviderMetadata;
    readonly sent: SmsTextRequest[] = [];
    failNext = 0;

    constructor(id = "fake") {
        this.metadata = {
            id,
            name: "Fake",
            production: true,
            supportsTemplates: false,
            supportsDeliveryReports: false,
            settings: [],
        };
    }

    async sendText(request: SmsTextRequest): Promise<SmsSendResult> {
        if (this.failNext > 0) {
            this.failNext -= 1;
            throw new SmsProviderError("out_of_credit", "out of credit (fake)");
        }
        this.sent.push(request);
        return { messageId: `fake-${this.sent.length}`, status: "sent" };
    }

    /** The code in the last text sent to `phone`, read from its WebOTP line. */
    lastCode(phone: string): string {
        const text = [...this.sent].reverse().find((message) => message.to === phone)?.text ?? "";
        const match = /#(\d{5})$/.exec(text);
        if (!match) throw new Error(`no signup code was sent to ${phone}`);
        return match[1];
    }
}

const SIGNUP_ENV_KEYS = [
    "SIGNUP_MODE",
    "SIGNUP_TRIAL_DAYS",
    "ACCOUNT_MAX_SHOPS",
    "ACCOUNT_SHOP_COOLDOWN_DAYS",
    "SIGNUP_SMS_HOURLY_CAP",
    "SIGNUP_BLOCKED_SLUGS",
    "SIGNUP_TEST_PHONES",
    "RAAYTI_ENV",
] as const;

type SignupEnvKey = (typeof SIGNUP_ENV_KEYS)[number];

/** Sets signup env keys for one test (`undefined` unsets). Numbers must be numbers, as `Env` would parse them. */
export function setSignupEnv(values: Partial<Record<SignupEnvKey, string | number | undefined>>): void {
    for (const [key, value] of Object.entries(values)) {
        (env as unknown as { set(key: string, value: unknown): void }).set(key, value);
        /** `Env.set` writes `process.env` too, where `undefined` would become the string "undefined". */
        if (value === undefined) delete process.env[key];
    }
}

/** Back to the shipped defaults: every signup key unset (signup closed). */
export function clearSignupEnv(): void {
    setSignupEnv(Object.fromEntries(SIGNUP_ENV_KEYS.map((key) => [key, undefined])));
}

/** Installs a fresh fake transport and returns it with the restore function. */
export function installFakeSms(id = "fake"): { sms: FakeSignupSms; restore: () => void } {
    const sms = new FakeSignupSms(id);
    return { sms, restore: setSignupSmsProvider(sms) };
}

/** Drops every signup row (the `cp-` shops themselves go with `resetPlatformFixtures`). */
export async function resetSignupTables(): Promise<void> {
    await admin().rawQuery("DELETE FROM signup_handoff_tokens");
    await admin().from("signups").delete();
    await admin().from("signup_verifications").delete();
}

let counter = 0;
/** A fresh Iranian mobile per call, so per-phone budgets never collide across cases. */
export function freshPhone(): string {
    counter += 1;
    return `0912${String(Date.now() % 1000).padStart(3, "0")}${String(counter % 10_000).padStart(4, "0")}`;
}

/** A `cp-` slug of letters only, so the digit-run rule never trips and the cleanup sweeps it. */
export function signupSlug(): string {
    const letters = "abcdefghijklmnopqrstuvwxyz";
    let tail = "";
    for (let i = 0; i < 8; i += 1) tail += letters[Math.floor(Math.random() * letters.length)];
    return `cp-${tail}`;
}

/** Requests and verifies a code for `phone` through the API and returns the `svt_` token. */
export async function verifiedToken(client: ApiClient, sms: FakeSignupSms, phone: string): Promise<string> {
    (await client.post("/api/v1/signup/otp").json({ phone })).assertStatus(200);
    const res = await client.post("/api/v1/signup/otp/verify").json({ phone, code: sms.lastCode(phone) });
    res.assertStatus(200);
    return res.body().data.verification_token as string;
}

export function idempotencyKey(): string {
    return randomUUID();
}
