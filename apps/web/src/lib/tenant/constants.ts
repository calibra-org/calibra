/**
 * Request header the proxy sets after resolving the `Host` to a tenant. `apiServer()` forwards it on
 * every API call so the backend scopes the request to that shop. The API accepts the same header
 * (`X-Raayti-Tenant`); HTTP header names are case-insensitive.
 */
export const TENANT_HEADER = "x-raayti-tenant";

/**
 * Request header carrying the already-validated tenant profile + branding (percent-encoded JSON)
 * from the proxy to server components, so the layout themes the page without a second round-trip.
 */
export const TENANT_DATA_HEADER = "x-raayti-tenant-data";

/**
 * Root domain shop subdomains live under: a shop is reached at `<slug>.<SHOPS_ROOT>`.
 * `raayti.com` in production; `shops.localhost` in dev (`aurora.shops.localhost:<port>`).
 */
export const SHOPS_ROOT = (process.env.NEXT_PUBLIC_SHOPS_ROOT ?? "raayti.com").toLowerCase();

/**
 * Request header carrying a paused shop's own face (percent-encoded JSON `PausedShop`) from the
 * proxy to `/platform/paused`. Trusted only next to the proxy mark: the platform pages are outside
 * the proxy's matcher, so a browser could otherwise send its own.
 */
export const PAUSED_SHOP_HEADER = "x-raayti-paused-shop";
