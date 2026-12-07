/**
 * `ALLOWED_ORIGINS` parsing for `config/cors.ts`.
 *
 * Entries are exact origins (`https://console.example.ir`, the one admin host
 * `https://admin.example.ir`) or single-label wildcards (`https://*.example.ir`) for the per-shop
 * storefront hosts, which cannot be enumerated up front. A wildcard matches exactly one DNS label,
 * so `https://*.admin.example.ir` accepts `https://aurora.admin.example.ir` but neither
 * `https://admin.example.ir` nor `https://a.b.admin.example.ir`: the admin host is always listed
 * exactly.
 */
export function parseAllowedOrigins(raw: string | undefined): string[] {
    return (raw ?? "")
        .split(",")
        .map((origin) => origin.trim().replace(/\/+$/, ""))
        .filter(Boolean);
}

function escapeRegExp(value: string): string {
    return value.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}

/** Compiles the allowlist into a predicate over a request's `Origin` header. */
export function compileOriginMatcher(origins: string[]): (origin: string) => boolean {
    const exact = new Set(origins.filter((o) => !o.includes("*")).map((o) => o.toLowerCase()));
    const patterns = origins
        .filter((o) => o.includes("*"))
        .map((o) => new RegExp(`^${escapeRegExp(o.toLowerCase()).replace(/\*/g, "[a-z0-9-]+")}$`));
    return (origin) => {
        const candidate = origin.toLowerCase();
        return exact.has(candidate) || patterns.some((re) => re.test(candidate));
    };
}

/**
 * Production must name its origins: an unset list falls back to reflecting every origin with
 * credentials, so boot fails instead. A bare `*` is rejected for the same reason.
 */
export function assertProductionOrigins(origins: string[], inProduction: boolean): void {
    if (!inProduction) return;
    if (origins.length === 0) {
        throw new Error(
            "ALLOWED_ORIGINS must be set in production (comma-separated origins, e.g. https://console.example.ir,https://admin.example.ir).",
        );
    }
    if (origins.includes("*")) {
        throw new Error("ALLOWED_ORIGINS must not contain a bare `*` in production; list the origins explicitly.");
    }
}
