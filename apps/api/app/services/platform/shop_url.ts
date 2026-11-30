import { shopDomainSuffix } from "#services/platform/domain_suffixes";
import env from "#start/env";

/**
 * The storefront origin for a tenant slug (no trailing slash): `SHOP_URL_TEMPLATE` (`{slug}`
 * substituted; the spin sets the local shop host) or `https://{slug}.<SHOP_DOMAIN_SUFFIX>`. Mirrors
 * {@link "#services/platform/admin_url"}.
 */
export function shopUrlFor(slug: string): string {
    const template = env.get("SHOP_URL_TEMPLATE") || `https://{slug}.${shopDomainSuffix()}`;
    return template.replace("{slug}", slug).replace(/\/+$/, "");
}
