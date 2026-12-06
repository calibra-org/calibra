// oxlint-disable-next-line raayti/no-direct-sdk-imports -- no session cookie or locale context exists yet: the exchange mints the bearer, so `apiServer()` has nothing to read; locale is pinned to fa explicitly
import { BackendError, createApiClient } from "@raayti/sdk";
import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";

import { apiOrigin, clientIpHeaders } from "#/lib/api-origin";
import { publicOrigin } from "#/lib/public-origin";
import { type HandoffSession, signupHandoffResponse } from "#/lib/signup-handoff";
import { TENANT_HEADER } from "#/lib/tenant/constants";
import { tenantRefFromHeaders } from "#/lib/tenant/current-tenant";

/**
 * Signup handoff (P8.5): lands a brand-new owner logged in on their shop's admin. The marketing page
 * sends the browser here with a one-time `sgh_` code; this handler exchanges it server-side
 * (`POST /api/v1/staff/auth/handoff/exchange`: the code is global, the answer is an account token
 * plus the new shop) and writes the session cookies. The
 * decision itself lives in `#/lib/signup-handoff` (unit tested); this file only wires the Host, the
 * API and the browser IP.
 *
 * Excluded from the per-tenant proxy by the `/api` matcher carve-out, so it runs as a normal route
 * handler — the only place httpOnly cookies can be set *and* a redirect sent in one response.
 */

export async function GET(request: NextRequest) {
    const tenant = await tenantRefFromHeaders();

    async function exchange(code: string, shop: string): Promise<HandoffSession | null> {
        const api = createApiClient({
            baseUrl: apiOrigin(),
            locale: "fa",
            /** The browser's IP, so the API's per-IP exchange limit counts this visitor, not the server. */
            headers: { [TENANT_HEADER]: shop, ...clientIpHeaders(request.headers) },
        });
        try {
            const { data } = await api.admin.POST("/api/v1/staff/auth/handoff/exchange", { body: { code } });
            if (!data?.data?.token?.value) return null;
            const session = data.data;
            const shopSlug = session.shop?.slug ?? shop;
            const membership = session.memberships.find((m) => m.shop.slug === shopSlug);
            const name = session.account.display_name?.trim();
            return {
                token: session.token.value,
                userId: Number(membership?.membership_id ?? session.account.id),
                email: session.account.email ?? null,
                displayName: name ? name : null,
                shopName: session.shop?.name ?? membership?.shop.name ?? shopSlug,
                ownerPhoneMasked: session.owner_phone_masked ?? null,
            };
        } catch (err) {
            if (err instanceof BackendError) return null;
            throw err;
        }
    }

    return signupHandoffResponse({
        code: request.nextUrl.searchParams.get("code"),
        tenant,
        origin: publicOrigin(request),
        headers: request.headers,
        exchange,
        csrfToken: randomUUID(),
    });
}
