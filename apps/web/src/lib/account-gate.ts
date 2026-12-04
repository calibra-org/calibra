import { shopCookieName } from "#/lib/cookie-names";
import { routes } from "#/lib/routes";
/**
 * The account area's guest gate at the proxy. Account pages are cached shells whose personal
 * content streams in a {@link ShopperHole} (`lib/live-hole.tsx`), which also sends a signed-out
 * shopper to the sign-in, but only after the shell has streamed (a 200 with a client redirect). A
 * request with no session cookie at all cannot be signed in, so the proxy answers it with a plain
 * 307 to the sign-in before anything renders; an expired or revoked session still reaches the hole.
 *
 * Pure (no request APIs): the proxy passes the pathname and whether the cookie is present.
 */

/** The httpOnly cookie that holds the API bearer token (written by the OTP sign-in); `__Host-` in production. */
export const SESSION_COOKIE = shopCookieName("raayti_session");

/** The signed-in-only area, without the locale prefix. */
const ACCOUNT_PREFIX = routes.account.overview.generate();

/**
 * Where a request without a session cookie for an account page goes: the sign-in page in the
 * request's locale, with the page (locale-less, query kept) as `next`. `null` when the request is
 * not for the account area or carries a session cookie.
 */
export function guestSignInRedirect(
    pathname: string,
    search: string,
    options: { hasSession: boolean; locales: readonly string[]; defaultLocale: string },
): string | null {
    if (options.hasSession) return null;
    const first = pathname.split("/")[1] ?? "";
    const prefixed = first !== options.defaultLocale && options.locales.includes(first);
    const rest = prefixed ? pathname.slice(first.length + 1) || "/" : pathname;
    if (rest !== ACCOUNT_PREFIX && !rest.startsWith(`${ACCOUNT_PREFIX}/`)) return null;
    const next = encodeURIComponent(`${rest}${search}`);
    return `${prefixed ? `/${first}` : ""}/login?next=${next}`;
}
