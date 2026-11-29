import { asciiDigits } from "#/lib/phone";

/**
 * Client-side check of an Iranian national ID (کد ملی) so the profile form can flag a typo before
 * the round trip. The API runs the same checksum and stays the authority. Persian digits are
 * accepted; ten identical digits are rejected (they pass the arithmetic by coincidence).
 */
export function normalizeNationalId(value: string): string {
    return asciiDigits(value).replace(/[\s-]/g, "");
}

export function isValidNationalId(value: string): boolean {
    const nid = normalizeNationalId(value);
    if (!/^\d{10}$/.test(nid) || /^(\d)\1{9}$/.test(nid)) return false;
    const digits = nid.split("").map(Number);
    const sum = digits.slice(0, 9).reduce((acc, d, i) => acc + d * (10 - i), 0);
    const remainder = sum % 11;
    const check = digits[9]!;
    return remainder < 2 ? check === remainder : check === 11 - remainder;
}
