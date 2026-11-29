/**
 * Turns the `TRUST_PROXY` env value into the `trustProxy` option of `config/app.ts`.
 *
 * Behind a reverse proxy (Caddy in `deploy/`), `request.protocol()`, `request.host()` and
 * `request.ip()` only honour `X-Forwarded-*` when the immediate peer is trusted. Without it every
 * media URL is minted as `http://` and the rate limiters key on the proxy's address.
 *
 *  - unset / empty → `undefined`, keeping Adonis' default (`loopback` only).
 *  - `true` / `false` → trust every / no hop. `true` is only safe when the port is unreachable
 *    except through the proxy.
 *  - anything else → a comma-separated list handed to `proxy-addr`: IPs, CIDRs, or the named ranges
 *    `loopback`, `linklocal`, `uniquelocal` (e.g. `loopback,172.16.0.0/12`). An invalid entry makes
 *    `proxy-addr` throw at boot.
 */
export function parseTrustProxy(raw: string | undefined): boolean | string | undefined {
    const value = raw?.trim();
    if (!value) return undefined;
    const lowered = value.toLowerCase();
    if (lowered === "true") return true;
    if (lowered === "false") return false;
    return value
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .join(",");
}
