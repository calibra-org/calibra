import env from "#start/env";

/**
 * Per-tenant admin URL template. `{slug}` is replaced with the tenant slug. Defaults to the
 * production per-tenant admin host; dev/spin sets `ADMIN_URL_TEMPLATE` to the local admin host
 * (`http://{slug}.admin.localhost:<port>`) so "log in to the customer panel" opens the right origin
 * instead of `calibra.app`.
 */
const DEFAULT_ADMIN_URL_TEMPLATE = "https://{slug}.admin.calibra.app";

/** The shop-admin origin for a tenant slug (no trailing slash). */
export function adminUrlFor(slug: string): string {
    return (env.get("ADMIN_URL_TEMPLATE") ?? DEFAULT_ADMIN_URL_TEMPLATE).replace("{slug}", slug).replace(/\/+$/, "");
}
