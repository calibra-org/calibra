import type { NextRequest } from "next/server";

import { CSRF_COOKIE, getSession } from "#/lib/auth";
import { TENANT_HEADER } from "#/lib/tenant/constants";
import { resolveHost, tenantRefFor } from "#/lib/tenant/resolve-host";

const PAGES = new Set(["home", "product", "listing"]);

/** The origin the browser used (behind the edge: `X-Forwarded-Host` / `-Proto`). */
function publicOrigin(request: NextRequest): string {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    if (host === null) return request.nextUrl.origin;
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? request.nextUrl.protocol.replace(":", "");
    return `${proto}://${host.split(",")[0]?.trim()}`;
}

function refuse(status: number): Response {
    return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * "Customize shop" (the storefront Composer's entry). The admin UI submits a form here
 * (`target="_blank"`, fields `csrf` = the `admin_csrf` cookie value and `page`). This handler reads
 * the admin session SERVER-SIDE, asks the API for a one-time, 60-second handoff token bound to this
 * shop, user and page, and answers 303 to the shop's `/__editor/start?t=…`. The admin bearer token
 * never leaves the admin server; only the one-time token travels in a URL.
 */
export async function POST(request: NextRequest): Promise<Response> {
    const session = await getSession();
    if (session === null) return refuse(401);
    if (request.headers.get("origin") !== publicOrigin(request)) return refuse(403);

    const form = await request.formData().catch(() => null);
    const csrf = form?.get("csrf");
    const cookie = request.cookies.get(CSRF_COOKIE)?.value;
    if (typeof csrf !== "string" || !cookie || csrf !== cookie) return refuse(403);
    const rawPage = form?.get("page");
    const page = typeof rawPage === "string" && PAGES.has(rawPage) ? rawPage : "home";

    const tenant = tenantRefFor(resolveHost(request.headers.get("host")));
    const base = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "");
    if (!tenant || !base) return refuse(404);

    const upstream = await fetch(`${base}/api/v1/admin/composer/handoff`, {
        method: "POST",
        headers: {
            authorization: `Bearer ${session.token}`,
            "content-type": "application/json",
            accept: "application/json",
            [TENANT_HEADER]: tenant,
        },
        body: JSON.stringify({ page }),
        cache: "no-store",
    }).catch(() => null);
    if (!upstream || upstream.status !== 201) return refuse(upstream?.status === 403 ? 403 : 502);
    const { data } = (await upstream.json()) as { data: { start_url: string } };
    if (!/^https?:\/\//.test(data.start_url)) return refuse(502);
    return new Response(null, {
        status: 303,
        headers: { Location: data.start_url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
}
