import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { signatureHeader } from "#/lib/revalidate/verify";

/**
 * Staff devices (decision D21, `docs/recommendations-reference.md`). Shops have owners only, and the
 * owner's own browsing of a small shop would dominate its numbers. `/__editor/start` marks the
 * browser the owner opened the editor in with a long-lived, signed, httpOnly first-party cookie;
 * from then on:
 *
 * - `/api/visit` drops every beacon from it (pageviews and Web Vitals), so it never reaches
 *   Audience, best sellers, co-views or an experiment;
 * - an order placed from it carries `x-raayti-staff` to `POST /checkout/submit`, signed with the
 *   secret shared with the API, and is stamped as a staff order.
 *
 * The cookie value is `v1.<issued unix seconds>.<mac>`, the MAC an HMAC over the shop host and the
 * issue time under a key only the shop servers hold, so a value cannot be invented or carried to
 * another shop's host. Personal widgets still render for the owner, who sees what shoppers see.
 */
export const STAFF_DEVICE_COOKIE = "raayti_staff";

/** A year: the browser stays marked between editor sessions. */
export const STAFF_DEVICE_MAX_AGE = 365 * 24 * 60 * 60;

/** The header the API reads on `POST /checkout/submit` and the fixed subject it signs. */
export const STAFF_ORDER_HEADER = "x-raayti-staff" as const;
const STAFF_ORDER_SUBJECT = "raayti-staff-order";

const G = globalThis as { __raaytiStaffKey?: Buffer };

function secret(): string | null {
    const value = process.env.STOREFRONT_REVALIDATE_SECRET?.trim();
    return value && value.length >= 32 ? value : null;
}

function staffKey(override?: string): Buffer {
    const shared = override ?? secret();
    if (shared) return Buffer.from(`raayti-staff-device|${shared}`);
    G.__raaytiStaffKey ??= randomBytes(32);
    return G.__raaytiStaffKey;
}

function normalizedHost(host: string): string {
    return host.trim().toLowerCase();
}

function mac(host: string, issued: string, key: Buffer): string {
    return createHmac("sha256", key)
        .update(`${normalizedHost(host)}|${issued}`)
        .digest("base64url")
        .slice(0, 32);
}

/** The cookie value marking this browser as a staff device of `host`. */
export function signStaffDevice(host: string, nowSeconds: number, keySecret?: string): string {
    const issued = String(Math.floor(nowSeconds));
    return `v1.${issued}.${mac(host, issued, staffKey(keySecret))}`;
}

/** Whether a cookie value marks this browser as a staff device of `host`. */
export function isStaffDevice(value: string | null | undefined, host: string | null | undefined, keySecret?: string): boolean {
    if (!value || !host) return false;
    const parts = value.split(".");
    if (parts.length !== 3 || parts[0] !== "v1" || !/^\d{1,12}$/.test(parts[1]!)) return false;
    const given = Buffer.from(parts[2]!);
    const expected = Buffer.from(mac(host, parts[1]!, staffKey(keySecret)));
    return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The `x-raayti-staff` value for a staff order, or `null` without a shared secret (nothing is marked). */
export function staffOrderSignature(nowSeconds: number, keySecret: string | null = secret()): string | null {
    return keySecret ? signatureHeader(keySecret, Math.floor(nowSeconds), STAFF_ORDER_SUBJECT) : null;
}
