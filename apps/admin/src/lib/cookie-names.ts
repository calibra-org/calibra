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

/** The httpOnly session cookie (JSON payload with the bearer token). */
export const SESSION_COOKIE = name("admin_session");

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
