import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signature checks for the API → storefront revalidation webhook (`POST /internal/revalidate`).
 * The API signs `t + "." + rawBody` with HMAC-SHA256 under the shared `STOREFRONT_REVALIDATE_SECRET`
 * and sends `x-calibra-signature: t=<unix seconds>,v1=<hex>` (the scheme of the API's PSP signatures).
 * Pure: the clock is an argument, so the window and the replay guard are unit-tested.
 */

/** The request header carrying the signature. */
export const SIGNATURE_HEADER = "x-calibra-signature";

/** How far (seconds) a signed timestamp may sit from this server's clock, either way. */
export const SIGNATURE_WINDOW_SECONDS = 300;

/** How long a delivery id is remembered (ms): longer than the window, so a replay always lands on a known id. */
export const REPLAY_TTL_MS = 10 * 60 * 1000;

export type SignatureFailure = "missing" | "malformed" | "stale" | "mismatch";

/** `t=<unix>,v1=<hex>[,v1=<hex>…]` → the timestamp and every v1 digest, or `null` when malformed. */
export function parseSignature(header: string | null): { timestamp: number; digests: string[] } | null {
    if (!header) return null;
    let timestamp: number | null = null;
    const digests: string[] = [];
    for (const part of header.split(",")) {
        const eq = part.indexOf("=");
        if (eq < 1) return null;
        const key = part.slice(0, eq).trim();
        const value = part.slice(eq + 1).trim();
        if (key === "t") {
            if (!/^\d{1,12}$/.test(value)) return null;
            timestamp = Number(value);
        } else if (key === "v1") {
            if (!/^[0-9a-f]{64}$/i.test(value)) return null;
            digests.push(value.toLowerCase());
        }
    }
    return timestamp === null || digests.length === 0 ? null : { timestamp, digests };
}

/** The hex HMAC-SHA256 of `timestamp + "." + body` (what the API sends as `v1`). */
export function signPayload(secret: string, timestamp: number, body: string): string {
    return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

/** The full header value for a body (the API's side; also the integration probe's). */
export function signatureHeader(secret: string, timestamp: number, body: string): string {
    return `t=${timestamp},v1=${signPayload(secret, timestamp, body)}`;
}

/**
 * Verify a delivery: a well-formed header, a timestamp inside the window, and a digest that matches
 * in constant time. Returns `null` when valid, else why not.
 */
export function verifySignature(
    secret: string,
    header: string | null,
    body: string,
    nowSeconds: number,
): SignatureFailure | null {
    if (!header) return "missing";
    const parsed = parseSignature(header);
    if (!parsed) return "malformed";
    if (Math.abs(nowSeconds - parsed.timestamp) > SIGNATURE_WINDOW_SECONDS) return "stale";
    const expected = Buffer.from(signPayload(secret, parsed.timestamp, body), "hex");
    const match = parsed.digests.some((digest) => {
        const given = Buffer.from(digest, "hex");
        return given.length === expected.length && timingSafeEqual(given, expected);
    });
    return match ? null : "mismatch";
}

/**
 * Delivery ids seen recently (per process), so a captured request cannot be replayed inside the
 * signature window. Bounded: the oldest ids are dropped first once `max` is reached.
 */
export class ReplayGuard {
    private readonly seen = new Map<string, number>();
    private readonly ttlMs: number;
    private readonly max: number;

    constructor(ttlMs = REPLAY_TTL_MS, max = 10_000) {
        this.ttlMs = ttlMs;
        this.max = max;
    }

    /** Record `id`; `false` when it was already seen within the TTL (a replay). */
    claim(id: string, nowMs: number): boolean {
        this.prune(nowMs);
        const at = this.seen.get(id);
        if (at !== undefined && nowMs - at < this.ttlMs) return false;
        this.seen.delete(id);
        this.seen.set(id, nowMs);
        while (this.seen.size > this.max) this.seen.delete(this.seen.keys().next().value!);
        return true;
    }

    /** Forget `id` (its delivery failed, so the sender's retry must be accepted). */
    release(id: string): void {
        this.seen.delete(id);
    }

    private prune(nowMs: number): void {
        for (const [id, at] of this.seen) {
            if (nowMs - at < this.ttlMs) break;
            this.seen.delete(id);
        }
    }
}
