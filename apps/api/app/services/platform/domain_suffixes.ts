import env from "#start/env";

/**
 * Hostname suffixes the platform hands out to tenants. A shop's storefront lives at
 * `<slug>.<SHOP_DOMAIN_SUFFIX>` and its admin panel at `<slug>.<ADMIN_DOMAIN_SUFFIX>`. Both are
 * deployment-specific (each deployment sets its own apexes), so they come from the env and
 * fall back to the reference `raayti.com` / `raayti.ir` hosts. The frontends' `NEXT_PUBLIC_SHOPS_ROOT` /
 * `NEXT_PUBLIC_ADMIN_ROOT` must carry the same values — `deploy/` derives them from
 * `RAAYTI_DOMAIN` (admin) and `RAAYTI_SHOP_DOMAIN` (shops).
 */
export const DEFAULT_SHOP_DOMAIN_SUFFIX = "raayti.com";
export const DEFAULT_ADMIN_DOMAIN_SUFFIX = "admin.raayti.ir";

function normalize(suffix: string): string {
    return suffix.trim().toLowerCase().replace(/^\.+/, "").replace(/\.+$/, "");
}

/** The storefront subdomain suffix, e.g. `example.com`. */
export function shopDomainSuffix(): string {
    return normalize(env.get("SHOP_DOMAIN_SUFFIX") || DEFAULT_SHOP_DOMAIN_SUFFIX);
}

/** The per-tenant admin subdomain suffix, e.g. `admin.example.ir`. */
export function adminDomainSuffix(): string {
    return normalize(env.get("ADMIN_DOMAIN_SUFFIX") || DEFAULT_ADMIN_DOMAIN_SUFFIX);
}

/** The conventional storefront host for a tenant slug. */
export function shopHostFor(slug: string): string {
    return `${slug}.${shopDomainSuffix()}`;
}
