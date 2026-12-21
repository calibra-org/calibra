import "server-only";
import { type ApiClient, createApiClient } from "@raayti/sdk";
import { getLocale } from "next-intl/server";
import { headers } from "next/headers";
import { connection } from "next/server";

import { clientHeaders } from "#/composer/runtime/bff";
import { API_CART_COOKIE, cartToken, persistCartToken, sessionToken } from "#/lib/session";
import { SHOPS_ROOT, TENANT_HEADER } from "#/lib/tenant/constants";
import { isProxyMarked, PROXY_MARK_HEADER } from "#/lib/tenant/proxy-mark";
import { resolveHost, tenantRefFor } from "#/lib/tenant/resolve-host";

/**
 * Read the API's `cart_token` Set-Cookie off a response: the new token, `null` when the API
 * cleared it (cart merged into the signed-in customer's), or `undefined` when it did not touch it.
 */
export function cartTokenFromSetCookie(setCookies: string[]): string | null | undefined {
    for (const raw of setCookies) {
        if (!raw.startsWith(`${API_CART_COOKIE}=`)) continue;
        const [pair, ...attrs] = raw.split(";");
        const value = decodeURIComponent(pair!.slice(API_CART_COOKIE.length + 1).trim());
        const cleared = attrs.some((attr) => {
            const [key, val] = attr.trim().split("=");
            if (key?.toLowerCase() === "max-age") return Number(val) <= 0;
            if (key?.toLowerCase() === "expires") return new Date(val ?? "").getTime() <= Date.now();
            return false;
        });
        return cleared || value === "" ? null : value;
    }
    return undefined;
}

/** How long one API call may take before the storefront gives up and says so. */
const API_TIMEOUT_MS = 15_000;

/**
 * The tenant ref for this request: the proxy's header, or the Host. Route handlers under `/api` sit
 * outside the proxy, so a tenant header there came from the browser, not the proxy: they pass
 * `fromHost` and the Host alone decides the shop. The header is read only on a request the proxy
 * marked (`proxy-mark.ts`); on any other request the Host decides.
 */
async function tenantRef(fromHost: boolean): Promise<string | null> {
    const store = await headers();
    const host = tenantRefFor(resolveHost(store.get("host"), SHOPS_ROOT));
    if (fromHost || !isProxyMarked(store.get(PROXY_MARK_HEADER))) return host;
    return store.get(TENANT_HEADER) ?? host;
}

/**
 * Server-only SDK client pinned to this request: the active locale (`Accept-Language`, so product
 * names and error messages come back in the shopper's language), the shop (`X-Raayti-Tenant`), the
 * shopper's bearer token, and the anonymous `cart_token` cookie. Any `cart_token` the API sets or
 * clears is mirrored onto the shop's domain (effective in server actions and route handlers).
 *
 * Route handlers (`app/api/*`) pass `tenantFromHost: true`. `client` forwards the shopper's IP (and,
 * with `"ip+agent"`, their browser) for endpoints the API limits per person; see `clientHeaders`.
 *
 * This is the only place the storefront constructs an SDK client.
 */
export async function apiServer(
    options: { locale?: string; tenantFromHost?: boolean; client?: "ip" | "ip+agent" } = {},
): Promise<ApiClient> {
    /**
     * This client is per request (session, cart, no-store fetches), so it always runs at request
     * time. Saying so here keeps a caller that reaches it during prerender (the product page's
     * delivery line) from hitting openapi-fetch's `Math.random()` request ids, which Cache
     * Components rejects. Cached reads use their own `"use cache"` loaders, never this client.
     */
    await connection();
    const [activeLocale, tenant, token, cart] = await Promise.all([
        getLocale(),
        tenantRef(options.tenantFromHost ?? false),
        sessionToken(),
        cartToken(),
    ]);
    const locale = options.locale ?? activeLocale;
    const forwarded: Record<string, string> = options.client
        ? clientHeaders(await headers(), { userAgent: options.client === "ip+agent" })
        : {};
    if (tenant) forwarded[TENANT_HEADER] = tenant;
    if (cart) forwarded.cookie = `${API_CART_COOKIE}=${cart}`;

    const trackingFetch: typeof fetch = async (input, init) => {
        /** A hung API must surface as a timeout the UI can explain and retry, not an endless spinner. */
        const signals = [AbortSignal.timeout(API_TIMEOUT_MS)];
        if (init?.signal) signals.push(init.signal);
        if (input instanceof Request) signals.push(input.signal);
        const signal = AbortSignal.any(signals);
        const response = await fetch(input, { ...init, signal, cache: "no-store" });
        const next = cartTokenFromSetCookie(response.headers.getSetCookie());
        if (next !== undefined && next !== cart) await persistCartToken(next);
        return response;
    };

    return createApiClient({
        baseUrl: process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL,
        locale,
        token: token ?? undefined,
        headers: forwarded,
        fetch: trackingFetch,
    });
}

/** The API origin the server talks to (an internal URL when `API_BASE_URL` is set). */
export function apiOrigin(): string {
    return (process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "").replace(/\/+$/, "");
}

/**
 * The tenant ref for an editor request: the Host only. Editor routes (`/__editor/*`, `/api/editor/*`)
 * sit outside the proxy, and the canvas frame's render must not trust a forwarded header either.
 */
export async function hostTenantRef(): Promise<string | null> {
    return tenantRef(true);
}

/**
 * Server-only SDK client for the Composer editor surface (`/api/v1/composer/*`): the editor session
 * token (`X-Raayti-Editor`, from the shop's httpOnly editor cookie), the shop from the Host, the
 * locale. It never forwards the shopper's bearer or cart cookie, and never caches. The editor BFF
 * route handler forwards raw requests with {@link apiOrigin} + the same headers instead.
 */
export async function apiEditor(token: string, options: { locale?: string } = {}): Promise<ApiClient> {
    const [activeLocale, tenant] = await Promise.all([getLocale(), hostTenantRef()]);
    const headers: Record<string, string> = { "x-raayti-editor": token };
    if (tenant) headers[TENANT_HEADER] = tenant;
    const noStore: typeof fetch = (input, init) =>
        fetch(input, { ...init, cache: "no-store", signal: AbortSignal.timeout(API_TIMEOUT_MS) });
    return createApiClient({ baseUrl: apiOrigin(), locale: options.locale ?? activeLocale, headers, fetch: noStore });
}
