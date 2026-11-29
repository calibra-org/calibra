/**
 * Normalize an Iranian mobile number typed in any digit script or prefix (`۰۹۱۲…`, `+98912…`,
 * `0098912…`, `912…`) to the `09xxxxxxxxx` form the API's OTP endpoints expect. Returns `null` when
 * it is not a mobile number.
 */
export function normalizeIranMobile(raw: string): string | null {
    const ascii = raw
        .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .replace(/[\s()-]/g, "");
    let digits = ascii.replace(/^\+/, "");
    if (digits.startsWith("0098")) digits = digits.slice(4);
    else if (digits.startsWith("98") && digits.length === 12) digits = digits.slice(2);
    if (digits.startsWith("9") && digits.length === 10) digits = `0${digits}`;
    return /^09\d{9}$/.test(digits) ? digits : null;
}

/** ASCII digits only (for OTP codes typed in Persian). */
export function asciiDigits(raw: string): string {
    return raw
        .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .replace(/\D/g, "");
}
