"use client";

import { type Subscription, Transmit } from "@adonisjs/transmit-client";

import { readCsrfCookie } from "#/lib/cookie-names";
import { getActiveShop } from "#/lib/queries/api-client";

/**
 * Live updates: one SSE connection per tab **and shop** (`docs/multi-workspace.md` §2.4), shared by
 * every {@link listen}. An EventSource's auth is fixed at its handshake, so the connection is
 * rebuilt when the shop changes (in practice a shop switch is a full navigation, which drops it
 * anyway).
 *
 * The base URL is `<origin>/<shop>`: the client hard-codes `${baseUrl}/__transmit/…`, so it calls
 * `/<shop>/__transmit/events|subscribe|unsubscribe`, which `next.config.ts` rewrites to the
 * same-origin proxy `/api/transmit/<shop>/…`. That proxy reads the session cookie server-side and
 * sends the shop upstream, so the token never reaches client JS. The subscribe / unsubscribe POSTs
 * carry the double-submit CSRF header; the events GET is a handshake and needs none.
 *
 * Reconnecting is ours, not the client's. An EventSource that is answered with an error status (the
 * API restarting behind the proxy) closes for good after one event, the client counts attempts it
 * never makes, and a subscribe that fails is silent, so a tab left open in the background went deaf
 * until it was reloaded. Any drop therefore throws the connection away and builds a new one, slower
 * each time, and at once when the network or the person comes back.
 */
export interface ListenHandlers<T> {
    onMessage: (message: T) => void;
    /** The channel is live. `recovered` after a drop: whatever was pushed meanwhile was missed, so refetch. */
    onUp?: (recovered: boolean) => void;
    /** The channel is not live (it could not open, or it dropped): poll until {@link onUp}. */
    onDown?: () => void;
}

interface Channel {
    listeners: Set<ListenHandlers<unknown>>;
    subscription: Subscription | null;
    state: "opening" | "up" | "down";
    /** It has been up before, so the next time is a recovery. */
    everUp: boolean;
    closing: number | null;
}

interface Connection {
    shop: string;
    transmit: Transmit | null;
    /** The stream is open, so a new channel can subscribe at once. */
    open: boolean;
    channels: Map<string, Channel>;
    attempt: number;
    retry: number | null;
}

/** The wait before each new try; the last one repeats. */
const RETRY_MS = [1_000, 3_000, 10_000, 30_000, 60_000] as const;
/** A channel outlives its last listener for a moment, so a remount does not unsubscribe what it is about to use. */
const CLOSE_AFTER_MS = 1_000;

let connection: Connection | null = null;

function attachCsrf(request: Request): void {
    const token = readCsrfCookie();
    if (token !== undefined) request.headers.set("x-csrf-token", token);
}

function setState(channel: Channel, state: "up" | "down"): void {
    if (channel.state === state) return;
    channel.state = state;
    const recovered = channel.everUp;
    if (state === "up") channel.everUp = true;
    for (const listener of channel.listeners) {
        if (state === "up") listener.onUp?.(recovered);
        else listener.onDown?.();
    }
}

async function subscribe(current: Connection, name: string, channel: Channel): Promise<void> {
    const { transmit } = current;
    if (transmit === null) return;
    const subscription = transmit.subscription(name);
    channel.subscription = subscription;
    subscription.onMessage((message) => {
        for (const listener of channel.listeners) listener.onMessage(message);
    });
    await subscription.create();
    if (channel.subscription === subscription) setState(channel, subscription.isCreated ? "up" : "down");
}

function connect(current: Connection): void {
    if (current.retry !== null) window.clearTimeout(current.retry);
    current.retry = null;
    let alive = true;
    const transmit = new Transmit({
        baseUrl: `${window.location.origin}/${encodeURIComponent(current.shop)}`,
        beforeSubscribe: attachCsrf,
        beforeUnsubscribe: attachCsrf,
        eventSourceFactory: (url, options) => {
            const source = new EventSource(url, options);
            source.addEventListener("error", () => {
                if (!alive) return;
                alive = false;
                source.close();
                drop(current);
            });
            return source;
        },
    });
    current.transmit = transmit;
    transmit.on("connected", () => {
        if (!alive) return;
        current.attempt = 0;
        current.open = true;
        for (const [name, channel] of current.channels) void subscribe(current, name, channel);
    });
}

function drop(current: Connection): void {
    if (current !== connection) return;
    current.transmit = null;
    current.open = false;
    for (const channel of current.channels.values()) {
        channel.subscription = null;
        setState(channel, "down");
    }
    const wait = RETRY_MS[Math.min(current.attempt, RETRY_MS.length - 1)] ?? 60_000;
    current.attempt += 1;
    current.retry = window.setTimeout(() => connect(current), wait * (0.8 + Math.random() * 0.4));
}

/** The network or the person is back: no reason to wait out the timer. */
function hurry(): void {
    if (connection === null || connection.retry === null || document.visibilityState === "hidden") return;
    connect(connection);
}

function connectionFor(shop: string): Connection {
    if (connection !== null && connection.shop === shop) return connection;
    if (connection === null) {
        window.addEventListener("online", hurry);
        document.addEventListener("visibilitychange", hurry);
    } else {
        if (connection.retry !== null) window.clearTimeout(connection.retry);
        connection.transmit?.close();
    }
    connection = { shop, transmit: null, open: false, channels: new Map(), attempt: 0, retry: null };
    connect(connection);
    return connection;
}

/** Follow `name` in the shop on screen until the returned function is called. */
export function listen<T>(name: string, handlers: ListenHandlers<T>): () => void {
    const shop = getActiveShop();
    if (shop === null) throw new Error("listen() needs a shop");
    const current = connectionFor(shop);
    const listener = handlers as ListenHandlers<unknown>;
    let channel = current.channels.get(name);
    if (channel === undefined) {
        channel = { listeners: new Set(), subscription: null, state: "opening", everUp: false, closing: null };
        current.channels.set(name, channel);
        /** Before the stream opens it waits with the rest; while it is down there is nothing to wait for yet. */
        if (current.open) void subscribe(current, name, channel);
        else if (current.retry !== null) channel.state = "down";
    }
    const joined = channel;
    if (joined.closing !== null) window.clearTimeout(joined.closing);
    joined.closing = null;
    joined.listeners.add(listener);
    if (joined.state === "up") listener.onUp?.(false);
    else if (joined.state === "down") listener.onDown?.();

    return () => {
        if (!joined.listeners.delete(listener) || joined.listeners.size > 0) return;
        joined.closing = window.setTimeout(() => {
            current.channels.delete(name);
            void joined.subscription?.delete();
        }, CLOSE_AFTER_MS);
    };
}
