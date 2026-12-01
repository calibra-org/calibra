import { signHmacSha256, verifyHmacSha256 } from "#services/payments/psp_signature";

/** Header carrying the webhook signature: `t=<unix seconds>,v1=<hex HMAC-SHA256>`. */
export const REVALIDATE_SIGNATURE_HEADER = "x-calibra-signature";

/** What is signed: the timestamp and the exact raw body, so neither can be swapped independently. */
function signedPayload(timestamp: number, rawBody: string): string {
    return `${timestamp}.${rawBody}`;
}

/**
 * The signature header value for a raw JSON body at `timestamp` (unix seconds). Reuses the PSP
 * HMAC helper (`signHmacSha256`); the web receiver recomputes it over `t + "." + body`, compares in
 * constant time, and refuses a `t` more than 300 s away from its clock (replay window), plus any
 * body `id` it has already seen.
 */
export function signRevalidateBody(rawBody: string, secret: string, timestamp: number): string {
    return `t=${timestamp},v1=${signHmacSha256(signedPayload(timestamp, rawBody), secret)}`;
}

/**
 * Verify a signature header (the receiver's half, kept here so both halves are tested together and
 * the web implementation has a reference). Returns `false` for a malformed header, a timestamp
 * outside `toleranceSeconds` of `nowSeconds`, or a wrong HMAC.
 */
export function verifyRevalidateSignature(
    rawBody: string,
    header: string | null | undefined,
    secret: string,
    nowSeconds: number,
    toleranceSeconds = 300,
): boolean {
    if (!header) return false;
    const parts = new Map(
        header.split(",").map((part) => {
            const index = part.indexOf("=");
            return index < 0 ? [part.trim(), ""] : [part.slice(0, index).trim(), part.slice(index + 1).trim()];
        }),
    );
    const timestamp = Number(parts.get("t"));
    const signature = parts.get("v1");
    if (!Number.isInteger(timestamp) || !signature) return false;
    if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
    return verifyHmacSha256(signedPayload(timestamp, rawBody), signature, secret);
}
