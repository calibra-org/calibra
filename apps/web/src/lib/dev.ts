import "server-only";

/**
 * The API's mock SMS inbox (`/__mock/sms`), shown next to the OTP form outside production so a
 * developer or founder trying the shop locally knows where the code went. `null` in production —
 * the mock routes don't exist there.
 */
export function devSmsInboxUrl(): string | null {
    if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_SHOW_DEV_HINTS !== "true") return null;
    const base = (process.env.NEXT_PUBLIC_API_BASE_URL ?? process.env.API_BASE_URL)?.replace(/\/+$/, "");
    return base ? `${base}/__mock/sms` : null;
}
