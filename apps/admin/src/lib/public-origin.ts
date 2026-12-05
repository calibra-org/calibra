/**
 * The origin the browser actually used. `request.nextUrl.origin` is the dev server's own bind
 * address (`https://0.0.0.0:13135` behind the spin's Caddy edge), so redirecting there sends the
 * browser to an unreachable host. Behind a proxy the public host and scheme arrive in
 * `X-Forwarded-Host` / `X-Forwarded-Proto` (falling back to `Host`).
 */
export function publicOrigin(request: {
    headers: { get(name: string): string | null };
    nextUrl: { origin: string; protocol: string };
}): string {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    if (host === null) return request.nextUrl.origin;
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? request.nextUrl.protocol.replace(":", "");
    return `${proto}://${host.split(",")[0]?.trim()}`;
}
