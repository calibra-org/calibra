/**
 * Proof that a request passed through the proxy. The proxy resolves the shop and forwards it to the
 * render as request headers (`x-calibra-tenant`, `x-calibra-tenant-data`); a request the proxy does
 * NOT run for (a path its matcher skips, `/__editor`, route handlers) carries whatever headers the
 * browser sent, so those headers mean nothing there. The proxy therefore also sets
 * {@link PROXY_MARK_HEADER} to a random per-process value, and the render trusts the tenant headers
 * only when the mark matches. The browser never learns the value (request headers are not echoed)
 * and it changes on every restart.
 *
 * Proxy and render share one Node process in a standalone server (Next 16 runs the proxy on the Node
 * runtime), so the value lives on `globalThis`: the proxy bundle and the app bundle are separate
 * module graphs.
 */

export const PROXY_MARK_HEADER = "x-calibra-proxy";

const G = globalThis as { __calibraProxyMark?: string };

/** This process's mark (created on first use). */
export function proxyMark(): string {
    G.__calibraProxyMark ??= `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
    return G.__calibraProxyMark;
}

/** Whether a request header value is this process's mark (so the request came through the proxy). */
export function isProxyMarked(value: string | null | undefined): boolean {
    const mark = G.__calibraProxyMark;
    if (!mark || typeof value !== "string" || value.length !== mark.length) return false;
    let diff = 0;
    for (let i = 0; i < mark.length; i += 1) diff |= mark.charCodeAt(i) ^ value.charCodeAt(i);
    return diff === 0;
}
