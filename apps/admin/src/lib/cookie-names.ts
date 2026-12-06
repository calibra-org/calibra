/**
 * The panel's session and CSRF cookie names, readable from client code too. The shops share the
 * console's and the shop admins' registrable domain (`<slug>.raayti.com`), so a sibling host could
 * plant a cookie with `Domain=raayti.com` that shadows a host-only one (cookie tossing). A `__Host-`
 * name cannot be set that way: the browser takes it only Secure, host-only and with `Path=/`. A
 * production build therefore uses the prefixed names (and always sets `Secure`, see
 * {@link SECURE_COOKIES}); a dev server keeps the plain ones.
 */
export const SECURE_COOKIES = process.env.NODE_ENV === "production";

const name = (base: string) => (SECURE_COOKIES ? `__Host-${base}` : base);

/**
 * The httpOnly global session: `{ token, accountId, email, displayName }` JSON, host-only on the
 * admin host. The account token carries no shop; each request names its shop in the path.
 */
export const SESSION_COOKIE = name("admin_session");

/**
 * A console operator's impersonation of one member in one shop: `{ token, shop, operatorId,
 * expiresAt }` JSON, httpOnly, 30 minutes. Separate from the session so impersonating never
 * replaces anyone's own sign-in in the same browser; used only on that shop's paths.
 */
export const IMPERSONATION_COOKIE = name("admin_impersonation");

/**
 * The last shop the person chose (the slug only), httpOnly, a year. A hint for the `/` resolver,
 * never authority: the resolver re-checks the membership. Written only on an explicit choice
 * (switcher, shop creation, an accepted invitation), never on a deep link.
 */
export const LAST_SHOP_COOKIE = name("admin_last_shop");

/**
 * The invitation token between `/invite/<token>` and the accept page, httpOnly, 15 minutes, so the
 * token leaves the address bar, history and any later `Referer`.
 */
export const INVITE_COOKIE = name("admin_invite");

/**
 * Double-submit CSRF cookie. Readable by client JS (mutation helpers echo the value into the
 * `X-CSRF-Token` header); the route-handler proxy compares header against cookie and rejects
 * mutations that don't match.
 */
export const CSRF_COOKIE = name("admin_csrf");

/**
 * Short-lived (10 minutes), httpOnly: the shop name and masked owner phone the signup handoff
 * leaves for the dashboard's welcome banner, so a person handed a link to someone else's new shop
 * notices whose shop they are in.
 */
export const WELCOME_COOKIE = name("admin_welcome");

/** Attributes to expire a panel cookie with: a `__Host-` deletion without `Secure` is refused. */
export function expiredCookie(cookieName: string) {
    return { name: cookieName, value: "", path: "/", secure: SECURE_COOKIES, maxAge: 0 } as const;
}

/** The double-submit CSRF value from `document.cookie`; `undefined` outside a browser. */
export function readCsrfCookie(): string | undefined {
    if (typeof document === "undefined") return undefined;
    for (const part of document.cookie.split(";")) {
        const [key, ...rest] = part.trim().split("=");
        if (key === CSRF_COOKIE) return decodeURIComponent(rest.join("="));
    }
    return undefined;
}
