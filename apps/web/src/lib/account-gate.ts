import { shopCookieName } from "#/lib/cookie-names";
import { routes } from "#/lib/routes";
import { safeNext } from "#/lib/safe-next";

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

interface LocaleOptions {
    locales: readonly string[];
    defaultLocale: string;
}

/** A pathname split into its locale prefix (`""` for the default locale) and the locale-less rest. */
function splitLocale(pathname: string, { locales, defaultLocale }: LocaleOptions): { prefix: string; rest: string } {
    const first = pathname.split("/")[1] ?? "";
    if (first === defaultLocale || !locales.includes(first)) return { prefix: "", rest: pathname };
    return { prefix: `/${first}`, rest: pathname.slice(first.length + 1) || "/" };
}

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
    options: LocaleOptions & { hasSession: boolean },
): string | null {
    if (options.hasSession) return null;
    const { prefix, rest } = splitLocale(pathname, options);
    if (rest !== ACCOUNT_PREFIX && !rest.startsWith(`${ACCOUNT_PREFIX}/`)) return null;
    const next = encodeURIComponent(`${rest}${search}`);
    return `${prefix}/login?next=${next}`;
}

/**
 * Where a shopper who is already signed in goes instead of the sign-in page: its `?next=` (or the
 * account) on the same origin, in the request's locale. `null` when the request is not for the
 * sign-in page. The sign-in page is a cached shell, so without this the form shows for a moment
 * before the page's own hole (`SignedInRedirect`) finds the session and moves on. The proxy first
 * asks the API whether the session is still good: an expired one must see the form.
 */
export function signedInRedirect(url: URL, origin: string, options: LocaleOptions): URL | null {
    const { prefix, rest } = splitLocale(url.pathname, options);
    if (rest !== routes.login.generate()) return null;
    const target = new URL(`${prefix}${safeNext(url.searchParams.get("next") ?? undefined)}`, origin);
    /** The URL parser drops tabs and newlines, which could turn a checked path into another host. */
    return target.origin === new URL(origin).origin ? target : new URL(`${prefix}${ACCOUNT_PREFIX}`, origin);
}
