import "server-only";

/**
 * Where this server reaches the API, and what it tells the API about the browser.
 *
 * `API_BASE_URL` is read at runtime and never reaches the browser. In production it is the API's
 * address on the internal network (`http://api:3333`, deploy/compose.yaml), the same path the
 * storefront takes: no TLS handshake and no Caddy hop per call, and Node keeps the plain sockets
 * alive. Without it (dev, tests) server calls use the public `NEXT_PUBLIC_API_BASE_URL`, as the
 * browser does.
 */
export function apiOrigin(): string | undefined {
    const base = process.env.API_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL;
    return base ? base.replace(/\/+$/, "") : undefined;
}

/**
 * The browser's IP for the API, as the `X-Forwarded-For` of a server-side call, so the API's
 * per-IP limits (sign-in, …) count each visitor instead of this server. Only `X-Real-IP` is read,
 * which the edge (Caddy, `header_up X-Real-IP {client_ip}`) overwrites on every request; a
 * client-sent `X-Forwarded-For` is never passed on. Empty without an edge (local dev).
 */
export function clientIpHeaders(incoming: { get(name: string): string | null }): Record<string, string> {
    const ip = incoming.get("x-real-ip")?.trim();
    return ip && /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? { "x-forwarded-for": ip } : {};
}
