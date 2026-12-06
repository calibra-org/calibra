"use client";

import { Transmit } from "@adonisjs/transmit-client";

import { readCsrfCookie } from "#/lib/cookie-names";
import { getActiveShop } from "#/lib/queries/api-client";

/**
 * Lazy, browser-only SSE client, one per tab **and shop** (`docs/multi-workspace.md` §2.4). An
 * EventSource's auth is fixed at its handshake, so the instance is recreated when the shop changes
 * (in practice a shop switch is a full navigation, which drops it anyway).
 *
 * The base URL is `<origin>/<shop>`: the client hard-codes `${baseUrl}/__transmit/…`, so it calls
 * `/<shop>/__transmit/events|subscribe|unsubscribe`, which `next.config.ts` rewrites to the
 * same-origin proxy `/api/transmit/<shop>/…`. That proxy reads the session cookie server-side and
 * sends the shop upstream, so the token never reaches client JS. The subscribe / unsubscribe POSTs
 * carry the double-submit CSRF header; the events GET is a handshake and needs none.
 */

let instance: { shop: string; transmit: Transmit } | null = null;

/** The SSE client for `shop` (default: the shop on screen). */
export function getTransmit(shop: string | null = getActiveShop()): Transmit {
    if (shop === null) throw new Error("getTransmit() needs a shop");
    if (instance !== null && instance.shop === shop) return instance.transmit;
    instance?.transmit.close();
    const transmit = new Transmit({
        baseUrl: `${window.location.origin}/${encodeURIComponent(shop)}`,
        beforeSubscribe: attachCsrf,
        beforeUnsubscribe: attachCsrf,
    });
    instance = { shop, transmit };
    return transmit;
}

function attachCsrf(request: Request): void {
    const token = readCsrfCookie();
    if (token !== undefined) {
        request.headers.set("x-csrf-token", token);
    }
}
