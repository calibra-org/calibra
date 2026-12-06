import "server-only";
import { createApiClient } from "@raayti/sdk";
import { getLocale } from "next-intl/server";
import { headers } from "next/headers";

import { apiOrigin, clientIpHeaders } from "./api-origin";
import { getSession, shopToken } from "./auth";
import { TENANT_HEADER } from "./tenant/constants";

/**
 * Server-only SDK factory pinned to the request's locale (`Accept-Language`) and bearer token.
 *
 * - `apiServer(shop)` is a shop call: it sends `X-Raayti-Tenant: <shop>` (the shop from the page's
 *   path, never `Host`) and the shop's bearer — the impersonation token when one is pinned to that
 *   shop, else the session's. Callers pass `shop` from layout or page params.
 * - `apiServer()` is account-level (`/api/v1/staff/*`): the session token, no shop header.
 */
export async function apiServer(shop?: string) {
    const locale = await getLocale();
    if (shop !== undefined) {
        const bearer = await shopToken(shop);
        return createApiClient({
            baseUrl: apiOrigin(),
            locale,
            ...(bearer ? { token: bearer.token } : {}),
            headers: { [TENANT_HEADER]: shop },
        });
    }
    const session = await getSession();
    return createApiClient({ baseUrl: apiOrigin(), locale, ...(session ? { token: session.token } : {}) });
}

/**
 * Server-only SDK factory for the tenant-less staff account surface (`/api/v1/staff/auth/*`) before
 * a session exists: the form's `locale` as `Accept-Language`, the browser's IP (so the API's per-IP
 * limits count this visitor, not this server), no bearer token and no shop header (the account is
 * global, `docs/multi-workspace.md` §5.1).
 */
export async function staffAuthApiServer(locale: string) {
    return createApiClient({ baseUrl: apiOrigin(), locale, headers: clientIpHeaders(await headers()) });
}

/** What {@link bearerApiServer} needs: each part only when the call has it. */
export interface BearerApiOptions {
    /** A bearer the caller already holds (a just-issued session, an impersonation or invite token). */
    token?: string | null;
    locale?: string;
    /** Sent as `X-Raayti-Tenant` for a shop call. */
    shop?: string;
    /** The browser's IP headers (`clientIpHeaders`), when the API's per-IP limits must count the visitor. */
    headers?: Record<string, string>;
}

/**
 * Server-only SDK factory for a call whose bearer is not the cookie session's (or is being checked
 * before it becomes one): sign-in, the impersonation landing and exit, membership checks against a
 * token in hand. Nothing is read from cookies here, which keeps it usable from `auth.ts` itself.
 */
export function bearerApiServer({ token, locale, shop, headers: extra }: BearerApiOptions = {}) {
    return createApiClient({
        baseUrl: apiOrigin(),
        ...(locale ? { locale } : {}),
        ...(token ? { token } : {}),
        headers: { ...extra, ...(shop ? { [TENANT_HEADER]: shop } : {}) },
    });
}
