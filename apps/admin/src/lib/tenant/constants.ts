import { locales } from "@raayti/shared/i18n";

/**
 * Request header naming the shop of an admin API call. The BFF route handlers and `apiServer(shop)`
 * send it with the slug taken from the URL path (`/<shop>/…`), never from `Host`; the API re-reads
 * the account's membership in that shop on every request (`docs/multi-workspace.md` §2.2). HTTP
 * header names are case-insensitive; the API accepts it as `X-Raayti-Tenant`.
 */
export const TENANT_HEADER = "x-raayti-tenant";

/**
 * The admin host: `dashboard.raayti.com` in production and staging, `admin.<spin>.raayti.localhost`
 * on a spin, `admin.localhost` in plain dev. Every shop's admin lives under it at `/<shop-slug>/…`;
 * the old per-shop hosts (`<slug>.admin.raayti.com`, `<slug>.<ADMIN_ROOT>`) only answer a 308 to
 * that path. Overridable via
 * `NEXT_PUBLIC_ADMIN_ROOT` (inlined at build time).
 */
export const ADMIN_ROOT = (process.env.NEXT_PUBLIC_ADMIN_ROOT ?? "dashboard.raayti.com").toLowerCase();

/**
 * Where "Exit impersonation" sends a platform operator back to — the control plane console. Falls
 * back to the admin's own login when unset.
 */
export const CONSOLE_URL = process.env.NEXT_PUBLIC_CONSOLE_URL ?? "";

/**
 * A shop slug as the first path segment: one DNS label of lowercase alphanumerics with inner
 * dashes, and never all digits (the API reads `^\d+$` as a tenant id, so `/42/orders` must not
 * address tenant 42).
 */
export const SHOP_SLUG_RE = /^(?!\d+$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * First path segments that are never a shop: every locale code, the account-level pages
 * (`login`, `forgot-password`, `reset-password`, `invite`, `shops`, `account`, `dev`, `oauth`), `logout`
 * and `api`. The API refuses these as slugs (`reserved_slugs.ts`), and `constants.test.ts` keeps the
 * page names equal to the account-level directories under `src/app/[locale]`.
 */
export const ADMIN_RESERVED_SEGMENTS: ReadonlySet<string> = new Set<string>([
    ...locales,
    "api",
    "logout",
    "login",
    "forgot-password",
    "reset-password",
    "invite",
    "shops",
    "account",
    "dev",
    "oauth",
]);

/** Whether `segment` can name a shop in an admin path (the slug shape, not reserved). */
export function isShopSlug(segment: string | null | undefined): segment is string {
    return typeof segment === "string" && SHOP_SLUG_RE.test(segment) && !ADMIN_RESERVED_SEGMENTS.has(segment);
}

/**
 * Request header the proxy sets on every page request: the path and query the browser asked for.
 * Server components cannot read their URL, and the sign-in redirect needs it for `next`.
 */
export const REQUEST_URL_HEADER = "x-admin-url";
