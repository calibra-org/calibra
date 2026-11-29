/**
 * Request header the proxy sets after resolving the `Host` to a tenant. `apiServer()` forwards it on
 * every API call so the backend scopes the request to that shop. The API accepts the same header
 * (`X-Calibra-Tenant`); HTTP header names are case-insensitive.
 */
export const TENANT_HEADER = "x-calibra-tenant";

/**
 * Request header carrying the already-validated tenant profile + branding (percent-encoded JSON)
 * from the proxy to server components, so the layout themes the page without a second round-trip.
 */
export const TENANT_DATA_HEADER = "x-calibra-tenant-data";

/**
 * The template this deployment implements. `apps/web` serves every tenant whose `template_key`
 * matches; a tenant routed here with a different template renders the "misrouted" page. A future
 * template (e.g. a Digikala-style one) ships as its own deployment with its own key.
 */
export const TEMPLATE_KEY = process.env.NEXT_PUBLIC_TEMPLATE_KEY ?? "default";

/**
 * Root domain shop subdomains live under: a shop is reached at `<slug>.<SHOPS_ROOT>`.
 * `shops.calibra.app` in production; `shops.localhost` in dev (`aurora.shops.localhost:<port>`).
 */
export const SHOPS_ROOT = (process.env.NEXT_PUBLIC_SHOPS_ROOT ?? "shops.calibra.app").toLowerCase();
