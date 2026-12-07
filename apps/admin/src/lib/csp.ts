/**
 * The admin's Content Security Policy (`docs/multi-workspace.md` §2.2). One origin now holds every
 * shop's session, so one XSS in any page could act in every shop the person belongs to; the policy
 * is the backstop. `proxy.ts` mints a fresh nonce per request and sends it as the request's CSP
 * header, which Next reads to stamp its own scripts.
 *
 * - `script-src 'nonce-…' 'strict-dynamic'`: only scripts Next (or a nonce'd script) loads run; an
 *   injected `<script>` or inline handler does not. `'unsafe-eval'` only in development, where React
 *   rebuilds server error stacks with `eval`.
 * - `style-src` keeps `'unsafe-inline'`: components set inline `style` attributes (sizes, colours,
 *   CSS variables), which a nonce cannot cover. Style injection cannot run script.
 * - `object-src 'none'`, `base-uri 'none'`: no plugins, no `<base>` hijack of relative URLs.
 * - `frame-ancestors 'self'`: the panel is never framed by another site (clickjacking).
 * - `form-action 'self'`: a form (or an injected one) can only post back to this origin.
 *
 * Images, media, fonts and connections are not restricted here: the media bucket's host differs per
 * environment, and the browser only talks to this origin's proxies anyway.
 */
export function contentSecurityPolicy(
    nonce: string,
    dev: boolean,
    options: { frameAncestors?: "'self'" | "'none'" } = {},
): string {
    return [
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
        "style-src 'self' 'unsafe-inline'",
        "object-src 'none'",
        "base-uri 'none'",
        `frame-ancestors ${options.frameAncestors ?? "'self'"}`,
        "form-action 'self'",
    ].join("; ");
}

/** A fresh nonce: 16 random bytes, base64. */
export function createNonce(): string {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
}

/**
 * The AI consent page (`/oauth/consent`, `docs/mcp.md` §2.4): it is never framed, not even by this
 * origin (`frame-ancestors 'none'`), and its `mar_` handle sits in the URL, so it sends no referrer.
 */
export function isConsentPath(pathname: string): boolean {
    return /^\/(?:en\/)?oauth\/consent\/?$/.test(pathname);
}
