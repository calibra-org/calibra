import { BackendError } from "@raayti/sdk";
import { type NextRequest, NextResponse } from "next/server";

import { bearerApiServer } from "#/lib/api";
import { getSession } from "#/lib/auth";
import { getPathname } from "#/lib/i18n/navigation";
import { publicOrigin } from "#/lib/public-origin";
import { accountRoutes, routes } from "#/lib/routes";
import { IMPERSONATION_MAX_AGE_SECONDS, writeImpersonation } from "#/lib/session-cookies";
import { isShopSlug } from "#/lib/tenant/constants";

/**
 * The console's "log in as" landing (`docs/multi-workspace.md` §2.3, §5.2). The platform mints a
 * 30-minute account token on the target member's account, pinned to one shop, and opens
 * `/api/impersonate?token=…` on the admin host. This route asks `GET /staff/me` with it: the API
 * answers an impersonation token with only the pinned shop and `impersonated_by`. Anything else (a
 * plain account token, a revoked or expired one) is refused, so a planted link can never swap in
 * someone's session.
 *
 * The token goes in its own cookie, used only on the pinned shop's paths; the browser's own session,
 * if any, stays and keeps working everywhere else. Then `/<shop>/dashboard`, where the shell shows
 * the impersonation banner. Root-level and outside the locale tree, so it can set httpOnly cookies
 * and redirect in one response.
 */
export async function GET(request: NextRequest) {
    const origin = publicOrigin(request);
    const login = new URL(getPathname({ href: accountRoutes.login.generate(), locale: "fa", shop: null }), origin);
    const token = request.nextUrl.searchParams.get("token");
    if (!token) return refuse(login);

    try {
        const api = bearerApiServer({ token });
        const { data } = await api.admin.GET("/api/v1/staff/me", {});
        const me = data?.data;
        const shop = me?.memberships[0]?.shop.slug;
        const operatorId = me?.impersonated_by;
        if (!me || typeof operatorId !== "number" || me.memberships.length !== 1 || !isShopSlug(shop)) return refuse(login);

        const response = NextResponse.redirect(
            new URL(getPathname({ href: routes.dashboard.generate(), locale: "fa", shop }), origin),
            303,
        );
        response.headers.set("referrer-policy", "no-referrer");
        response.headers.set("cache-control", "no-store");
        const hasSession = (await getSession()) !== null;
        writeImpersonation(
            response.cookies,
            { token, shop, operatorId, expiresAt: Date.now() + IMPERSONATION_MAX_AGE_SECONDS * 1000 },
            !hasSession,
        );
        return response;
    } catch (err) {
        if (err instanceof BackendError) return refuse(login);
        throw err;
    }
}

function refuse(login: URL): NextResponse {
    const response = NextResponse.redirect(login, 303);
    response.headers.set("referrer-policy", "no-referrer");
    return response;
}
