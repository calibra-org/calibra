import "server-only";
import { type ApiClient, createApiClient } from "@calibra/sdk";
import { getLocale } from "next-intl/server";
import { headers } from "next/headers";

import { CART_COOKIE, cartToken, persistCartToken, sessionToken } from "#/lib/session";
import { SHOPS_ROOT, TENANT_HEADER } from "#/lib/tenant/constants";
import { resolveHost, tenantRefFor } from "#/lib/tenant/resolve-host";

/**
 * Read the API's `cart_token` Set-Cookie off a response: the new token, `null` when the API
 * cleared it (cart merged into the signed-in customer's), or `undefined` when it did not touch it.
 */
export function cartTokenFromSetCookie(setCookies: string[]): string | null | undefined {
    for (const raw of setCookies) {
        if (!raw.startsWith(`${CART_COOKIE}=`)) continue;
        const [pair, ...attrs] = raw.split(";");
        const value = decodeURIComponent(pair!.slice(CART_COOKIE.length + 1).trim());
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

/** The tenant ref for this request: the proxy's header, or (route handlers outside the proxy) the Host. */
async function tenantRef(): Promise<string | null> {
    const store = await headers();
    return store.get(TENANT_HEADER) ?? tenantRefFor(resolveHost(store.get("host"), SHOPS_ROOT));
}

/**
 * Server-only SDK client pinned to this request: the active locale (`Accept-Language`, so product
 * names and error messages come back in the shopper's language), the shop (`X-Calibra-Tenant`), the
 * shopper's bearer token, and the anonymous `cart_token` cookie. Any `cart_token` the API sets or
 * clears is mirrored onto the shop's domain (effective in server actions and route handlers).
 *
 * This is the only place the storefront constructs an SDK client.
 */
export async function apiServer(options: { locale?: string } = {}): Promise<ApiClient> {
    const [activeLocale, tenant, token, cart] = await Promise.all([getLocale(), tenantRef(), sessionToken(), cartToken()]);
    const locale = options.locale ?? activeLocale;
    const forwarded: Record<string, string> = {};
    if (tenant) forwarded[TENANT_HEADER] = tenant;
    if (cart) forwarded.cookie = `${CART_COOKIE}=${cart}`;

    const trackingFetch: typeof fetch = async (input, init) => {
        const response = await fetch(input, { ...init, cache: "no-store" });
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
