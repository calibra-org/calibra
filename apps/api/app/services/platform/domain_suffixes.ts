import { isReservedSlug } from "#services/platform/reserved_slugs";
import env from "#start/env";

/**
 * Hostname suffixes the platform hands out to tenants. A shop's storefront lives at
 * `<slug>.<SHOP_DOMAIN_SUFFIX>` and its admin panel at `<slug>.<ADMIN_DOMAIN_SUFFIX>`. Both are
 * deployment-specific, so they come from the env and fall back to the reference single-domain layout
 * (`raayti.com` for shops, `dashboard.raayti.com` for the shop dashboard). The frontends' `NEXT_PUBLIC_SHOPS_ROOT` /
 * `NEXT_PUBLIC_ADMIN_ROOT` must carry the same values — `deploy/` derives them from `RAAYTI_SHOP_DOMAIN`
 * (shops, defaults to `RAAYTI_DOMAIN`) and `RAAYTI_DOMAIN` (admin).
 */
export const DEFAULT_SHOP_DOMAIN_SUFFIX = "raayti.com";
export const DEFAULT_ADMIN_DOMAIN_SUFFIX = "dashboard.raayti.com";

function normalize(suffix: string): string {
    return suffix.trim().toLowerCase().replace(/^\.+/, "").replace(/\.+$/, "");
}

/** The storefront subdomain suffix, e.g. `example.com`. */
export function shopDomainSuffix(): string {
    return normalize(env.get("SHOP_DOMAIN_SUFFIX") || DEFAULT_SHOP_DOMAIN_SUFFIX);
}

/** The shop dashboard host, e.g. `dashboard.example.com` (the old per-shop hosts were `<slug>.admin.<apex>`). */
export function adminDomainSuffix(): string {
    return normalize(env.get("ADMIN_DOMAIN_SUFFIX") || DEFAULT_ADMIN_DOMAIN_SUFFIX);
}

/**
 * The platform apex (`RAAYTI_DOMAIN`: `api.`, `console.`, `*.admin.` live under it), derived from
 * the admin suffix by dropping its first label (`dashboard.raayti.com` → `raayti.com`).
 */
export function platformDomain(): string {
    const admin = adminDomainSuffix();
    const dot = admin.indexOf(".");
    return dot === -1 ? admin : admin.slice(dot + 1);
}

/** Whether shops and the platform share one apex (`<slug>.raayti.com` next to `api.raayti.com`). */
export function sharesPlatformApex(): boolean {
    return shopDomainSuffix() === platformDomain();
}

/** The conventional storefront host for a tenant slug. */
export function shopHostFor(slug: string): string {
    return `${slug}.${shopDomainSuffix()}`;
}

function normalizeHost(host: string): string {
    return host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

/**
 * Whether `host` belongs to the platform rather than to a shop, so it must never resolve to a tenant
 * nor get an on-demand certificate as one. True for either apex, any host under the platform apex, a
 * reserved label under the shop apex (`api.raayti.com`, `admin.raayti.com`, `staging.raayti.com`, …)
 * and any multi-label host under the shop apex (`x.admin.raayti.com`, `demo.staging.raayti.com`): a
 * storefront host is exactly one non-reserved label under the shop apex.
 */
export function isPlatformHost(rawHost: string): boolean {
    const host = normalizeHost(rawHost);
    const shop = shopDomainSuffix();
    const platform = platformDomain();
    if (host === shop || host === platform) return true;
    if (host.endsWith(`.${shop}`)) {
        const label = host.slice(0, -(shop.length + 1));
        return label.includes(".") || isReservedSlug(label);
    }
    return host.endsWith(`.${platform}`);
}

/**
 * Whether `host` sits on a domain the platform itself manages (either apex or anything under them),
 * so it can never be attached to a shop as a custom domain.
 */
export function isPlatformManagedDomain(rawHost: string): boolean {
    const host = normalizeHost(rawHost);
    return [shopDomainSuffix(), platformDomain()].some((apex) => host === apex || host.endsWith(`.${apex}`));
}
