/** A section / slide id: 6–24 URL-safe characters, unique within the design. */
export const ID_PATTERN = /^[A-Za-z0-9_-]{6,24}$/;

export function isValidId(value: unknown): value is string {
    return typeof value === "string" && ID_PATTERN.test(value);
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/**
 * A fresh random id (`s_` + 10 characters). Uses Web Crypto, which Node, the browser and the edge
 * runtime all provide. `prefix` lets slides read differently in a document (`sl_…`).
 */
export function newSectionId(prefix = "s_"): string {
    const bytes = new Uint8Array(10);
    globalThis.crypto.getRandomValues(bytes);
    let out = prefix;
    for (const byte of bytes) out += ALPHABET[byte % ALPHABET.length];
    return out;
}

/**
 * Deterministic JSON with object keys sorted at every level, so two documents with the same content
 * always serialize (and hash) the same. `undefined` members are dropped like `JSON.stringify` does.
 */
export function canonicalJson(value: unknown): string {
    return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(sortKeys);
    if (value !== null && typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const key of Object.keys(value as Record<string, unknown>).sort()) {
            const member = (value as Record<string, unknown>)[key];
            if (member !== undefined) out[key] = sortKeys(member);
        }
        return out;
    }
    return value;
}

/** UTF-8 byte length of a string (the 256 KB document cap is measured on canonical JSON). */
export function utf8Length(value: string): number {
    return new TextEncoder().encode(value).length;
}
