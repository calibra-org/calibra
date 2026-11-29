import { adminDomainSuffix } from "#services/platform/domain_suffixes";
import env from "#start/env";

/**
 * Per-tenant admin URL template. `{slug}` is replaced with the tenant slug. Defaults to
 * `https://{slug}.<ADMIN_DOMAIN_SUFFIX>` (the production per-tenant admin host); dev/spin sets
 * `ADMIN_URL_TEMPLATE` to the local admin host (`http://{slug}.admin.localhost:<port>`) so "log in
 * to the customer panel" opens the right origin.
 */
function adminUrlTemplate(): string {
    return env.get("ADMIN_URL_TEMPLATE") || `https://{slug}.${adminDomainSuffix()}`;
}

/** The shop-admin origin for a tenant slug (no trailing slash). */
export function adminUrlFor(slug: string): string {
    return adminUrlTemplate().replace("{slug}", slug).replace(/\/+$/, "");
}
