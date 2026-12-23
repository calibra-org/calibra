// oxlint-disable-next-line raayti/no-direct-sdk-imports -- no session exists yet: the exchange mints the bearer, so `apiServer()` has nothing to read; locale is pinned to fa explicitly
import { BackendError, createApiClient } from "@raayti/sdk";
import { getTranslations } from "next-intl/server";
import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";

import { apiOrigin, clientIpHeaders } from "#/lib/api-origin";
import { CSRF_COOKIE, getSession } from "#/lib/auth";
import { publicOrigin } from "#/lib/public-origin";
import { type HandoffSession, type InterstitialCopy, signupHandoffResponse } from "#/lib/signup-handoff";

/**
 * Signup handoff: lands a brand-new owner signed in on their shop's dashboard. The marketing page
 * sends the browser here with a one-time `sgh_` code; this handler exchanges it server-side
 * (`POST /api/v1/staff/auth/handoff/exchange`, global: the answer is an account token plus the new
 * shop). The decision, including the confirm page a signed-in browser gets first, lives in
 * `#/lib/signup-handoff` (unit tested); this file wires the API, the cookies and the copy.
 *
 * Root-level and outside the locale tree, so it can set httpOnly cookies and redirect in one response.
 */
function exchangeWith(request: NextRequest) {
    return async (code: string): Promise<HandoffSession | null> => {
        const api = createApiClient({
            baseUrl: apiOrigin(),
            locale: "fa",
            /** The browser's IP, so the API's per-IP exchange limit counts this visitor, not the server. */
            headers: clientIpHeaders(request.headers),
        });
        try {
            const { data } = await api.admin.POST("/api/v1/staff/auth/handoff/exchange", { body: { code } });
            const session = data?.data;
            const shop = session?.shop?.slug ?? session?.memberships[0]?.shop.slug;
            if (!session?.token?.value || !shop) return null;
            const name = session.account.display_name?.trim();
            return {
                token: session.token.value,
                accountId: Number(session.account.id),
                email: session.account.email ?? null,
                displayName: name ? name : null,
                shop,
                shopName: session.shop?.name ?? session.memberships.find((m) => m.shop.slug === shop)?.shop.name ?? shop,
                ownerPhoneMasked: session.owner_phone_masked ?? null,
                newShop: session.new_shop === true,
            };
        } catch (err) {
            if (err instanceof BackendError) return null;
            throw err;
        }
    };
}

async function copy(): Promise<InterstitialCopy> {
    const t = await getTranslations({ locale: "fa", namespace: "SignupHandoff" });
    return { lang: "fa", dir: "rtl", title: t("title"), body: t("body"), proceed: t("proceed"), cancel: t("cancel") };
}

export async function GET(request: NextRequest) {
    return signupHandoffResponse({
        method: "GET",
        code: request.nextUrl.searchParams.get("code"),
        origin: publicOrigin(request),
        headers: request.headers,
        exchange: exchangeWith(request),
        session: await getSession(),
        csrfCookie: request.cookies.get(CSRF_COOKIE)?.value ?? null,
        csrfForm: null,
        csrfToken: randomUUID(),
        copy: await copy(),
    });
}

/** The confirm page's form: same decision, with the double-submit CSRF echo checked. */
export async function POST(request: NextRequest) {
    const form = await request.formData().catch(() => null);
    const field = (name: string) => {
        const value = form?.get(name);
        return typeof value === "string" ? value : null;
    };
    return signupHandoffResponse({
        method: "POST",
        code: field("code"),
        origin: publicOrigin(request),
        headers: request.headers,
        exchange: exchangeWith(request),
        session: await getSession(),
        csrfCookie: request.cookies.get(CSRF_COOKIE)?.value ?? null,
        csrfForm: field("csrf"),
        csrfToken: randomUUID(),
        copy: await copy(),
    });
}
