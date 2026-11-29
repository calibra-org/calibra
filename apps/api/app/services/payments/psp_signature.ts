import { createHmac, timingSafeEqual } from "node:crypto";

/** Hex HMAC-SHA256 of a raw body — the signature scheme for PSP server-to-server notifications. */
export function signHmacSha256(rawBody: string, secret: string): string {
    return createHmac("sha256", secret).update(rawBody).digest("hex");
}

/** Constant-time comparison of a received hex signature against the expected one. */
export function verifyHmacSha256(rawBody: string, signature: string | undefined | null, secret: string): boolean {
    if (!signature) return false;
    const expected = signHmacSha256(rawBody, secret);
    return expected.length === signature.length && timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}
