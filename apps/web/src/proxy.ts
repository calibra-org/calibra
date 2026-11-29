import createMiddleware from "next-intl/middleware";
import { type NextRequest, NextResponse } from "next/server";

import { routing } from "#/lib/i18n/routing";
import { SHOPS_ROOT, TEMPLATE_KEY, TENANT_DATA_HEADER, TENANT_HEADER } from "#/lib/tenant/constants";
import type { StorefrontTenant } from "#/lib/tenant/current-tenant";
import { resolveHost, tenantRefFor } from "#/lib/tenant/resolve-host";

const handleI18n = createMiddleware(routing);

type Outcome = { status: "ok"; tenant: StorefrontTenant } | { status: "not-found" } | { status: "unavailable" };

/**
 * Validate a tenant ref against the API's public tenant endpoint. The API answers 404 for an
 * unknown ref and 503 for a suspended/archived shop, so the status maps straight onto a routing
 * outcome. A transport error is treated as not-found — fail closed, never render an unscoped shop.
 * The endpoint is cached server-side, so this stays cheap per request.
 */
async function fetchTenant(ref: string): Promise<Outcome> {
    const base = (process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL)?.replace(/\/+$/, "");
    if (!base) return { status: "not-found" };
    try {
        const res = await fetch(`${base}/api/v1/storefront/tenant`, {
            headers: { [TENANT_HEADER]: ref, accept: "application/json" },
            cache: "no-store",
        });
        if (res.status === 503) return { status: "unavailable" };
        if (!res.ok) return { status: "not-found" };
        const body = (await res.json()) as { data: StorefrontTenant };
        return { status: "ok", tenant: body.data };
    } catch {
        return { status: "not-found" };
    }
}

/** Internal rewrite to a platform state page; the visitor's URL stays as typed. */
function platformRewrite(request: NextRequest, segment: string): NextResponse {
    return NextResponse.rewrite(new URL(`/platform/${segment}`, request.url));
}

/**
 * Storefront request pipeline. The `Host` resolves to a tenant ref, the ref is validated against the
 * API, and every non-OK outcome rewrites to a `/platform/*` page — so no shop route ever renders
 * without an active, correctly-templated tenant. On success the tenant rides to the render path as
 * request headers (`x-calibra-tenant` for API scoping, `x-calibra-tenant-data` for branding) and the
 * request continues through next-intl's locale routing. Tenant and locale are independent axes.
 */
export default async function proxy(request: NextRequest) {
    const ref = tenantRefFor(resolveHost(request.headers.get("host"), SHOPS_ROOT));
    if (ref === null) return platformRewrite(request, "not-found");

    const outcome = await fetchTenant(ref);
    if (outcome.status === "unavailable") return platformRewrite(request, "unavailable");
    if (outcome.status !== "ok") return platformRewrite(request, "not-found");
    if (outcome.tenant.template_key !== TEMPLATE_KEY) return platformRewrite(request, "misrouted");

    const intl = handleI18n(request);
    /** A locale redirect (e.g. stripping the default-locale prefix) re-enters the proxy — pass it on. */
    if (intl.headers.has("location")) return intl;

    const encoded = encodeURIComponent(JSON.stringify(outcome.tenant));

    /**
     * next-intl forwards the request-header set to the render via Next's `x-middleware-*` protocol;
     * append our two headers to that set. Without an override set, replicate next-intl's decision.
     */
    const overrides = intl.headers.get("x-middleware-override-headers");
    if (overrides !== null) {
        intl.headers.set("x-middleware-override-headers", `${overrides},${TENANT_HEADER},${TENANT_DATA_HEADER}`);
        intl.headers.set(`x-middleware-request-${TENANT_HEADER}`, ref);
        intl.headers.set(`x-middleware-request-${TENANT_DATA_HEADER}`, encoded);
        return intl;
    }

    const requestHeaders = new Headers(request.headers);
    requestHeaders.set(TENANT_HEADER, ref);
    requestHeaders.set(TENANT_DATA_HEADER, encoded);
    const rewrite = intl.headers.get("x-middleware-rewrite");
    const response = rewrite
        ? NextResponse.rewrite(new URL(rewrite, request.url), { request: { headers: requestHeaders } })
        : NextResponse.next({ request: { headers: requestHeaders } });
    for (const cookie of intl.cookies.getAll()) response.cookies.set(cookie);
    return response;
}

export const config = {
    /**
     * Every route request except Next internals, route handlers under `/api`, the platform state
     * pages, and static files. Only known static extensions are excluded, so a product slug that
     * happens to contain a dot still reaches the shop.
     */
    matcher: [
        "/((?!api|platform|_next|_vercel|.*\\.(?:ico|png|jpe?g|gif|svg|webp|avif|txt|xml|webmanifest|js|css|map|woff2?)$).*)",
    ],
};
