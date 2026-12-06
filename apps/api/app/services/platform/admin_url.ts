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

/**
 * The single admin origin (no trailing slash): `ADMIN_ORIGIN`, else `https://<ADMIN_DOMAIN_SUFFIX>`
 * (`docs/multi-workspace.md` §2.1). Account-level links (impersonation, staff mails) use it.
 *
 * Outside production one of the two must be set: the fallback is the production host, so a dev or
 * test link would otherwise carry a live token to `https://admin.raayti.com`. The spin writes
 * `ADMIN_ORIGIN`; `.env.test` pins it.
 */
export function adminOrigin(): string {
    const configured = env.get("ADMIN_ORIGIN");
    if (!configured && !env.get("ADMIN_DOMAIN_SUFFIX") && env.get("NODE_ENV") !== "production") {
        throw new Error("ADMIN_ORIGIN (or ADMIN_DOMAIN_SUFFIX) must be set outside production");
    }
    return (configured || `https://${adminDomainSuffix()}`).replace(/\/+$/, "");
}
