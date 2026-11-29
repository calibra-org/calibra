/** Only same-site relative paths are accepted as a post-login destination (no open redirect). */
export function safeNext(raw: string | string[] | undefined, fallback = "/account"): string {
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
    return value;
}
