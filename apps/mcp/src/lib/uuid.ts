import { createHash, randomBytes } from "node:crypto";

/** A UUID v7 (RFC 9562): 48-bit Unix milliseconds, version 7, variant 10, 74 random bits. */
export function uuidv7(now: number = Date.now()): string {
    const bytes = randomBytes(16);
    const ms = BigInt(now);
    for (let i = 0; i < 6; i += 1) bytes[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
    bytes[6] = (bytes[6]! & 0x0f) | 0x70;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    return dashed(bytes);
}

/**
 * The same UUID for the same `seed` (sha256, stamped version 5 and variant 10), for an API that takes a
 * client-made UUID where a retry must send the one it sent before.
 */
export function stableUuid(seed: string): string {
    const bytes = createHash("sha256").update(seed, "utf8").digest().subarray(0, 16);
    bytes[6] = (bytes[6]! & 0x0f) | 0x50;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    return dashed(bytes);
}

function dashed(bytes: Buffer): string {
    const hex = bytes.toString("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
