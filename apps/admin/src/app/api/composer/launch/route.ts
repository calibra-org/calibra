import type { NextRequest } from "next/server";
import { createHash } from "node:crypto";

import { CSRF_COOKIE, getSession } from "#/lib/auth";
import { TENANT_HEADER } from "#/lib/tenant/constants";
import { resolveHost, tenantRefFor } from "#/lib/tenant/resolve-host";

const PAGES = new Set(["home", "product", "listing"]);
const LOCALES = new Set(["fa", "en"]);

/**
 * The origin the browser used: the `Host` (the edge keeps it) with the scheme the admin is served
 * on. A production build is always HTTPS; only a dev server trusts `x-forwarded-proto`. The
 * client-settable `X-Forwarded-Host` never shapes it.
 */
function publicOrigin(request: NextRequest): string | null {
    const host = request.headers.get("host")?.trim().toLowerCase();
    if (!host || !/^[a-z0-9.-]+(:\d{1,5})?$/.test(host)) return null;
    const secure =
        process.env.NODE_ENV === "production"
            ? true
            : (request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? request.nextUrl.protocol.replace(":", "")) ===
              "https";
    return `${secure ? "https" : "http"}://${host}`;
}

function refuse(status: number): Response {
    return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * The launch page: a form that POSTs the one-time token to the shop's `/__editor/start` and submits
 * itself. The token never appears in a URL (no access log, history or Referer carries it), and the
 * shop only accepts the exchange when the browser's `Origin` is this shop's admin, so a start link
 * forwarded to someone else signs nobody in. `Referrer-Policy: origin` keeps the `Origin` header
 * (a `no-referrer` page would send `Origin: null`). Strict CSP: only this exact inline script runs.
 */
function launchPage(action: string, token: string, locale: string): Response {
    const script = `document.forms[0].submit();`;
    const hash = createHash("sha256").update(script).digest("base64");
    const label = locale === "en" ? "Open the shop editor" : "باز کردن ویرایشگر فروشگاه";
    const html = `<!doctype html><html lang="${locale}" dir="${locale === "en" ? "ltr" : "rtl"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="origin"><title>…</title><style>body{font:16px/1.7 system-ui,sans-serif;display:grid;place-items:center;min-height:100dvh;margin:0;padding:16px;color:#1f2430;background:#fafafa}button{font:inherit;padding:.5rem 1rem;border-radius:.5rem;border:1px solid #c8ccd4;background:#fff;cursor:pointer}</style></head><body><form method="post" action="${escapeHtml(action)}"><input type="hidden" name="t" value="${escapeHtml(token)}"><input type="hidden" name="locale" value="${escapeHtml(locale)}"><noscript><button type="submit">${label}</button></noscript></form><script>${script}</script></body></html>`;
    const formAction = new URL(action).origin;
    return new Response(html, {
        status: 200,
        headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Referrer-Policy": "origin",
            "X-Robots-Tag": "noindex",
            "Content-Security-Policy": `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; form-action ${formAction}; frame-ancestors 'none'; base-uri 'none'`,
        },
    });
}

/**
 * "Customize shop" (the storefront Composer's entry). The admin UI submits a form here
 * (`target="_blank"`, fields `csrf` = the `admin_csrf` cookie value, `page` and `locale`). This
 * handler reads the admin session SERVER-SIDE, asks the API for a one-time, 60-second handoff token
 * bound to this shop, user and page, and answers with a self-submitting form that POSTs it to the
 * shop's `/__editor/start` (see `launchPage`). The admin bearer token never leaves the admin server.
 */
export async function POST(request: NextRequest): Promise<Response> {
    const session = await getSession();
    if (session === null) return refuse(401);
    const origin = publicOrigin(request);
    if (origin === null || request.headers.get("origin") !== origin) return refuse(403);

    const form = await request.formData().catch(() => null);
    const csrf = form?.get("csrf");
    const cookie = request.cookies.get(CSRF_COOKIE)?.value;
    if (typeof csrf !== "string" || !cookie || csrf !== cookie) return refuse(403);
    const rawPage = form?.get("page");
    const page = typeof rawPage === "string" && PAGES.has(rawPage) ? rawPage : "home";
    const rawLocale = form?.get("locale");
    const locale = typeof rawLocale === "string" && LOCALES.has(rawLocale) ? rawLocale : "fa";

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
    let start: URL;
    try {
        start = new URL(data.start_url);
    } catch {
        return refuse(502);
    }
    const token = start.searchParams.get("t");
    if (!/^https?:$/.test(start.protocol) || !token) return refuse(502);
    return launchPage(`${start.origin}${start.pathname}`, token, locale);
}
