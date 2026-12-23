import { createHmac } from "node:crypto";

import env from "#start/env";

/** What the raayti.com forms share: telling a bot from a person, and remembering a client without its address. */

/** A form sent sooner than this after it was rendered is a bot. */
export const FORM_MIN_FILL_MS = 2000;

export type FormDropReason = "honeypot" | "too_fast";

/**
 * Whether a submit is a bot that should get a silent 200: the hidden `website` field was filled, or
 * the form came back less than {@link FORM_MIN_FILL_MS} after `form_started_at`. The timestamp may be
 * Unix seconds or milliseconds; a missing one, or one in the future, skips the timing check rather
 * than dropping a real person whose clock is off.
 */
export function formDropReason(
    input: { website?: string | null; formStartedAt?: number | null },
    now = Date.now(),
): FormDropReason | null {
    if (input.website && input.website.trim() !== "") return "honeypot";
    const started = input.formStartedAt;
    if (typeof started === "number" && started > 0) {
        const startedMs = started < 1e12 ? started * 1000 : started;
        const elapsed = now - startedMs;
        if (elapsed >= 0 && elapsed < FORM_MIN_FILL_MS) return "too_fast";
    }
    return null;
}

/**
 * HMAC-SHA256 of a client identifier (IP or user agent) under `APP_KEY`, hex. Lets an operator see that
 * many signups came from one source without the table ever holding the address itself. The `lead:`
 * prefix dates from the first form that used it and must stay: stored hashes are compared with new ones.
 */
export function clientHash(kind: "ip" | "ua", value: string | null | undefined): string | null {
    const raw = value?.trim();
    if (!raw) return null;
    return createHmac("sha256", env.get("APP_KEY")).update(`lead:${kind}:${raw}`).digest("hex");
}
