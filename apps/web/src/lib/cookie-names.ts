/**
 * Names of the shop's own cookies. Shops share a registrable domain with the console, the shop
 * admins and every other shop (`<slug>.raayti.com`), so a sibling host could plant a cookie with
 * `Domain=raayti.com` that shadows a host-only one (cookie tossing). A `__Host-` name cannot be set
 * that way: the browser accepts it only Secure, host-only and with `Path=/`. Production builds
 * therefore use the prefixed names and always set `Secure`; a dev server (plain HTTP) and the local
 * `RAAYTI_EDITOR_INSECURE_COOKIE=1` opt-out (a production build on plain HTTP) keep the plain names,
 * the same rule as the editor cookie (`composer/runtime/editor-cookie.ts`).
 */
export function hostCookiesEnabled(
    production = process.env.NODE_ENV === "production",
    allowInsecure = process.env.RAAYTI_EDITOR_INSECURE_COOKIE === "1",
): boolean {
    return production && !allowInsecure;
}

/** `__Host-<base>` where {@link hostCookiesEnabled}, else `<base>`. */
export function shopCookieName(base: string, prefixed = hostCookiesEnabled()): string {
    return prefixed ? `__Host-${base}` : base;
}
