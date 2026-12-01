import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { signatureHeader } from "#/lib/revalidate/verify";

import { isVisitorId } from "./visit";

/**
 * Guards of the Audience beacon (`POST /api/visit`, security review finding 5):
 *
 * - **Signed visitor ids.** The `calibra_vid` cookie holds `<id>.<mac>`, the MAC an HMAC of the id
 *   under a key only the shop servers hold. A browser cannot choose its own id (to land in the
 *   Speed sample, or to pose as another visitor): an id the server did not mint is replaced.
 * - **Signed forwards.** The API accepts `POST /storefront/visits|vitals` only with
 *   `x-calibra-beacon: t=…,v1=HMAC(secret, t + "." + body)` (`StorefrontBeaconMiddleware`).
 * - **A per-IP budget** of beacons a minute in each process (generous: many shoppers share one
 *   carrier-grade NAT address).
 *
 * The key is `STOREFRONT_REVALIDATE_SECRET` (shared with the API); without it a per-process random
 * key signs cookies and nothing is forwarded (the API would refuse it anyway).
 */

/** The request header the API checks. */
export const BEACON_SIGNATURE_HEADER = "x-calibra-beacon" as const;

/** Beacons one client address may send per minute (per process). */
export const BEACONS_PER_IP_PER_MINUTE = 240;

const G = globalThis as { __calibraVisitorKey?: Buffer };

function secret(): string | null {
    const value = process.env.STOREFRONT_REVALIDATE_SECRET?.trim();
    return value && value.length >= 32 ? value : null;
}

function visitorKey(override?: string): Buffer {
    const shared = override ?? secret();
    if (shared) return Buffer.from(`calibra-visitor|${shared}`);
    G.__calibraVisitorKey ??= randomBytes(32);
    return G.__calibraVisitorKey;
}

function mac(id: string, key: Buffer): string {
    return createHmac("sha256", key).update(id).digest("base64url").slice(0, 22);
}

/** The cookie value for a visitor id: `<id>.<mac>`. */
export function signVisitorId(id: string, keySecret?: string): string {
    return `${id}.${mac(id, visitorKey(keySecret))}`;
}

/** The visitor id in a cookie value, or `null` when it is missing, malformed or not minted by us. */
export function readVisitorId(value: string | null | undefined, keySecret?: string): string | null {
    if (!value) return null;
    const dot = value.indexOf(".");
    if (dot < 0) return null;
    const id = value.slice(0, dot);
    const given = Buffer.from(value.slice(dot + 1));
    if (!isVisitorId(id)) return null;
    const expected = Buffer.from(mac(id, visitorKey(keySecret)));
    return given.length === expected.length && timingSafeEqual(given, expected) ? id : null;
}

/** The signature header for a forwarded beacon body, or `null` when no shared secret is configured. */
export function beaconSignature(body: string, nowSeconds: number, keySecret: string | null = secret()): string | null {
    return keySecret ? signatureHeader(keySecret, nowSeconds, body) : null;
}

/** A fixed-window count of beacons per client address (bounded; oldest addresses dropped first). */
export class BeaconRateLimiter {
    private readonly windows = new Map<string, { start: number; count: number }>();
    private readonly perMinute: number;
    private readonly max: number;

    constructor(perMinute = BEACONS_PER_IP_PER_MINUTE, max = 20_000) {
        this.perMinute = perMinute;
        this.max = max;
    }

    /** Count one beacon from `address`; `false` when it is over this minute's budget. */
    allow(address: string, nowMs: number): boolean {
        const current = this.windows.get(address);
        if (!current || nowMs - current.start >= 60_000) {
            this.windows.delete(address);
            this.windows.set(address, { start: nowMs, count: 1 });
            while (this.windows.size > this.max) this.windows.delete(this.windows.keys().next().value!);
            return true;
        }
        current.count += 1;
        return current.count <= this.perMinute;
    }
}

/**
 * Whether a beacon request may be read at all: JSON, and sent by the shop's own page. Every browser
 * that runs the beacon sends `Sec-Fetch-Site`, so a request without it is a script, not a page.
 */
export function isSameOriginJson(contentType: string | null, fetchSite: string | null): boolean {
    return Boolean(contentType?.startsWith("application/json")) && fetchSite === "same-origin";
}
