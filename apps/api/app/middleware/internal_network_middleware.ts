import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";
import { BlockList, isIPv4 } from "node:net";

/**
 * Loopback + private ranges a sibling container (Caddy, cron) dials from. Public addresses never
 * fall in here, so a mis-published API port still refuses `/internal/*` callers from the internet.
 */
const INTERNAL = new BlockList();
INTERNAL.addSubnet("127.0.0.0", 8, "ipv4");
INTERNAL.addSubnet("10.0.0.0", 8, "ipv4");
INTERNAL.addSubnet("172.16.0.0", 12, "ipv4");
INTERNAL.addSubnet("192.168.0.0", 16, "ipv4");
INTERNAL.addAddress("::1", "ipv6");
INTERNAL.addSubnet("fc00::", 7, "ipv6");

/** Whether a raw socket address is loopback or private (IPv4-mapped IPv6 unwrapped). */
export function isInternalAddress(address: string | undefined): boolean {
    if (!address) return false;
    const mapped = address.startsWith("::ffff:") ? address.slice("::ffff:".length) : address;
    return isIPv4(mapped) ? INTERNAL.check(mapped, "ipv4") : INTERNAL.check(mapped, "ipv6");
}

/**
 * Guards the `/internal/*` routes: only a direct caller on the private network may reach them.
 * Two checks, because the edge proxy itself sits on that network:
 *
 *  1. The raw socket peer must be internal — `X-Forwarded-For` is deliberately ignored, so
 *     `TRUST_PROXY` cannot widen this.
 *  2. The request must carry no `X-Forwarded-For` — Caddy stamps it on every proxied public
 *     request, while its own on-demand-TLS `ask` call is a direct dial without it.
 *
 * The edge additionally refuses `/internal/*` (see `deploy/caddy/Caddyfile`). Failing either check
 * answers 404 so the surface is not advertised.
 */
export default async function internalNetwork(ctx: HttpContext, next: NextFn) {
    const peer = ctx.request.request.socket.remoteAddress;
    if (!isInternalAddress(peer) || ctx.request.header("X-Forwarded-For")) {
        return ctx.response.status(404).send({ errors: [{ message: "Not found", code: "E_ROUTE_NOT_FOUND" }] });
    }
    return next();
}
