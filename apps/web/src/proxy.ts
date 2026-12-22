import createMiddleware from "next-intl/middleware";
import { type NextRequest, NextResponse } from "next/server";

import {
    COMPOSER_FRAME_HEADER,
    COMPOSER_VERSION_HEADER,
    COMPOSER_VERSION_TARGET_HEADER,
    DRAFT_MODE_COOKIE,
    editorTokenFrom,
    FRAME_PARAM,
    FRAME_VERSION_PARAM,
    FRAME_VERSION_TARGET_PARAM,
} from "#/composer/runtime/editor-cookie";
import { DraftRenderLimiter, EDITOR_SCOPE_COOKIE, scopeKey, verifyEditorScope } from "#/composer/runtime/editor-scope";
import { guestSignInRedirect, SESSION_COOKIE, signedInRedirect } from "#/lib/account-gate";
import {
    internalPostPath,
    isPostIndex,
    loadPostIndex,
    POST_INDEX_SIGNATURE_HEADER,
    type PostDecision,
    type PostIndex,
    postIndexSignature,
    resolvePostRequest,
} from "#/lib/blog/proxy-posts";
import {
    internalPagePath,
    isPageIndex,
    loadPageIndex,
    PAGE_INDEX_SIGNATURE_HEADER,
    type PageDecision,
    type PageIndex,
    pageIndexSignature,
    REDIRECT_CACHE_CONTROL,
    resolvePageRequest,
    UNAVAILABLE_RETRY_AFTER,
} from "#/lib/content-page/proxy-pages";
import { seoRoute } from "#/lib/content-page/seo-paths";
import { routing } from "#/lib/i18n/routing";
import { SALES_INVOICE_HEADERS, salesInvoiceRequest } from "#/lib/sales-invoice/request";
import {
    allowedTemplates,
    previewRequest,
    RESERVED_NOT_FOUND_SEGMENT,
    selectTemplate,
    TEMPLATE_HEADER,
    TEMPLATE_PREVIEW_COOKIE,
} from "#/lib/templates/registry";
import { buildTemplateRewrite } from "#/lib/templates/rewrite";
import { PAUSED_SHOP_HEADER, SHOPS_ROOT, TENANT_DATA_HEADER, TENANT_HEADER } from "#/lib/tenant/constants";
import type { StorefrontTenant } from "#/lib/tenant/current-tenant";
import { PROXY_MARK_HEADER, proxyMark } from "#/lib/tenant/proxy-mark";
import { resolveHost, tenantRefFor } from "#/lib/tenant/resolve-host";
import { cachedTenant, pausedShopFrom503, rememberTenant, type TenantOutcome } from "#/lib/tenant/tenant-lookup";

const handleI18n = createMiddleware(routing);

type Outcome = TenantOutcome;

/** Whether `?template=` previews are honoured (never in production unless explicitly enabled). */
const PREVIEW_ENABLED = process.env.NODE_ENV !== "production" || process.env.TEMPLATE_PREVIEW === "1";

/**
 * The templates this deployment serves (`TEMPLATE_KEYS`, default: every registered one). A
 * server-only variable read at runtime, so a deploy can change it without a rebuild (`NEXT_PUBLIC_*`
 * values are frozen into the build).
 */
const ALLOWED_TEMPLATES = allowedTemplates(process.env.TEMPLATE_KEYS);

/**
 * Validate a tenant ref against the API's public tenant endpoint. The API answers 404 for an
 * unknown ref and 503 for a suspended/archived shop, so the status maps straight onto a routing
 * outcome. A transport error is treated as not-found — fail closed, never render an unscoped shop.
 * Answers are reused in-process for a short while (`lib/tenant/tenant-lookup.ts`); a transport
 * error is never remembered.
 */
async function lookupTenant(ref: string): Promise<Outcome> {
    const cached = cachedTenant(ref);
    if (cached) return cached;
    const fetched = await fetchTenant(ref);
    if (fetched !== null) rememberTenant(ref, fetched);
    return fetched ?? { status: "not-found" };
}

/** The API's answer for a ref, or `null` on a transport error (not cached, fail closed). */
async function fetchTenant(ref: string): Promise<Outcome | null> {
    const base = (process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL)?.replace(/\/+$/, "");
    if (!base) return { status: "not-found" };
    try {
        const res = await fetch(`${base}/api/v1/storefront/tenant`, {
            headers: { [TENANT_HEADER]: ref, accept: "application/json" },
            cache: "no-store",
        });
        if (res.status === 503) return { status: "unavailable", ...pausedShopFrom503(await res.json().catch(() => null)) };
        if (res.status === 404) return { status: "not-found" };
        if (!res.ok) return null;
        const body = (await res.json()) as { data: StorefrontTenant };
        return { status: "ok", tenant: body.data };
    } catch {
        return null;
    }
}

/**
 * Whether the API still accepts a shopper's session. `unknown` (API slow or down) decides nothing:
 * the sign-in page then renders and its own hole settles it.
 */
async function sessionState(ref: string, token: string): Promise<"valid" | "expired" | "unknown"> {
    const base = (process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL)?.replace(/\/+$/, "");
    if (!base) return "unknown";
    try {
        const res = await fetch(`${base}/api/v1/account/me`, {
            headers: { [TENANT_HEADER]: ref, authorization: `Bearer ${token}`, accept: "application/json" },
            cache: "no-store",
            signal: AbortSignal.timeout(3_000),
        });
        if (res.ok) return "valid";
        return res.status === 401 ? "expired" : "unknown";
    } catch {
        return "unknown";
    }
}

/**
 * The shop's content page index (`GET /storefront/pages/index`, live pages only), or `null` on any
 * failure (never remembered; the proxy then serves a stale copy or answers 503).
 */
async function fetchPageIndex(ref: string): Promise<PageIndex | null> {
    const base = (process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL)?.replace(/\/+$/, "");
    if (!base) return null;
    try {
        const signature = await pageIndexSignature(ref, Math.floor(Date.now() / 1000));
        const res = await fetch(`${base}/api/v1/storefront/pages/index`, {
            headers: {
                [TENANT_HEADER]: ref,
                accept: "application/json",
                ...(signature ? { [PAGE_INDEX_SIGNATURE_HEADER]: signature } : {}),
            },
            cache: "no-store",
            signal: AbortSignal.timeout(5_000),
        });
        if (!res.ok) return null;
        const body = (await res.json()) as { data?: unknown };
        return isPageIndex(body.data) ? body.data : null;
    } catch {
        return null;
    }
}

/**
 * The shop's posts index (`GET /storefront/posts/index`, live posts and archives with their page
 * counts), or `null` on any failure (never remembered; the proxy then serves a stale copy or 503).
 */
async function fetchPostIndex(ref: string): Promise<PostIndex | null> {
    const base = (process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL)?.replace(/\/+$/, "");
    if (!base) return null;
    try {
        const signature = await postIndexSignature(ref, Math.floor(Date.now() / 1000));
        const res = await fetch(`${base}/api/v1/storefront/posts/index`, {
            headers: {
                [TENANT_HEADER]: ref,
                accept: "application/json",
                ...(signature ? { [POST_INDEX_SIGNATURE_HEADER]: signature } : {}),
            },
            cache: "no-store",
            signal: AbortSignal.timeout(5_000),
        });
        if (!res.ok) return null;
        const body = (await res.json()) as { data?: unknown };
        return isPostIndex(body.data) ? body.data : null;
    } catch {
        return null;
    }
}

/**
 * Resolve `/blog/...` before any render (blog spec §7.2). The index is read only when the decision
 * needs it: the index page, a preview and a malformed segment are decided without it.
 */
async function postDecision(request: NextRequest, ref: string, slug: string): Promise<PostDecision> {
    const input = { pathname: request.nextUrl.pathname, locales: routing.locales, defaultLocale: routing.defaultLocale };
    const first = resolvePostRequest({ ...input, index: null });
    if (first.kind !== "unavailable") return first;
    return resolvePostRequest({ ...input, index: await loadPostIndex(slug, () => fetchPostIndex(ref)) });
}

/**
 * Resolve `/pages/{x}` before any render (docs/pages.md §7.1). The index is read only when the
 * decision needs it: an id in the editor's frame and a non-canonical segment are decided without it.
 */
async function pageDecision(request: NextRequest, frame: boolean, ref: string, slug: string): Promise<PageDecision> {
    const input = {
        pathname: request.nextUrl.pathname,
        locales: routing.locales,
        defaultLocale: routing.defaultLocale,
        frame,
    };
    const first = resolvePageRequest({ ...input, index: null });
    if (first.kind !== "unavailable") return first;
    return resolvePageRequest({ ...input, index: await loadPageIndex(slug, () => fetchPageIndex(ref)) });
}

/** The origin the visitor used: the shop's `Host` and the edge's scheme (`x-forwarded-proto`). */
function shopOrigin(request: NextRequest): string {
    const host = request.headers.get("host") ?? request.nextUrl.host;
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || request.nextUrl.protocol.replace(":", "");
    return `${proto === "https" ? "https" : "http"}://${host}`;
}

/** `url` with another pathname (query string kept). */
function withPathname(url: string, pathname: string): string {
    const next = new URL(url);
    next.pathname = pathname;
    return next.toString();
}

/** Internal rewrite to a platform state page; the visitor's URL stays as typed. */
function platformRewrite(request: NextRequest, segment: string): NextResponse {
    return NextResponse.rewrite(new URL(`/platform/${segment}`, request.url));
}

/**
 * The request headers the render should see: the incoming set, next-intl's overrides (forwarded via
 * Next's `x-middleware-request-*` protocol), and ours.
 */
function renderHeaders(request: NextRequest, intl: NextResponse, extra: Record<string, string>): Headers {
    const headers = new Headers(request.headers);
    const overrides = intl.headers.get("x-middleware-override-headers");
    for (const name of overrides?.split(",") ?? []) {
        const value = intl.headers.get(`x-middleware-request-${name}`);
        if (value !== null) headers.set(name, value);
    }
    for (const [name, value] of Object.entries(extra)) headers.set(name, value);
    return headers;
}

/**
 * Composer response headers. Every shop response may only be framed by the shop itself (the editor's
 * canvas is a same-origin iframe; nobody else frames a shop). A browser holding an editor cookie gets
 * private, uncacheable, unindexed responses: a draft must never land in a shared cache.
 */
function withComposerHeaders(response: NextResponse, editor: boolean): NextResponse {
    response.headers.set("Content-Security-Policy", "frame-ancestors 'self'");
    if (editor) {
        response.headers.set("Cache-Control", "private, no-store");
        response.headers.set("Vary", "Cookie");
        response.headers.set("X-Robots-Tag", "noindex");
    }
    return response;
}

/** Apply a `?template=` preview change to the response cookie (dev only; `null` leaves it alone). */
function withPreviewCookie(response: NextResponse, change: string | null): NextResponse {
    if (change === null) return response;
    if (change === "") response.cookies.delete(TEMPLATE_PREVIEW_COOKIE);
    else response.cookies.set(TEMPLATE_PREVIEW_COOKIE, change, { path: "/", sameSite: "lax", httpOnly: true });
    return response;
}

/**
 * Storefront request pipeline. The `Host` resolves to a tenant ref, the ref is validated against the
 * API, and every non-OK outcome rewrites to a `/platform/*` page — so no shop route ever renders
 * without an active tenant whose template this app serves. The shop's `template_key` picks a route
 * tree from the template registry (`lib/templates/registry.ts`): `default` renders `app/[locale]`,
 * `bazaar` renders `app/bazaar/[tenant]/[locale]` (the shop slug is a route param, so its pages are
 * cached per shop), through an internal rewrite after next-intl's locale
 * routing (the visitor's URL never changes). On success the tenant rides to the render path as
 * request headers (`x-raayti-tenant` for API scoping, `x-raayti-tenant-data` for branding,
 * `x-raayti-template`). Tenant, template and locale are independent axes.
 */
/** Draft Mode renders per editor session per minute (this process). */
const draftRenders = new DraftRenderLimiter();

/**
 * Whether this request's Draft Mode cookie may switch the cache off: an editor cookie, plus the scope
 * cookie `/__editor/start` signed for THIS host and THIS editor session (`editor-scope.ts`). The Draft
 * Mode value itself is the same for every shop, so it proves nothing on its own.
 */
async function draftScoped(request: NextRequest, token: string | null): Promise<boolean> {
    if (token === null) return false;
    return verifyEditorScope(request.cookies.get(EDITOR_SCOPE_COOKIE)?.value, {
        host: request.headers.get("host"),
        token,
        nowSeconds: Math.floor(Date.now() / 1000),
        key: await scopeKey(),
    });
}

export default async function proxy(request: NextRequest) {
    const token = editorTokenFrom((name) => request.cookies.get(name)?.value);
    const editor = token !== null;
    /**
     * Draft Mode (the cache bypass) is honoured only for a verified editor scope, and at most
     * `DRAFT_RENDERS_PER_MINUTE` renders a minute per editor session. Otherwise the cookie is dropped
     * from the forwarded request (every rewrite below copies `request.headers`, which `cookies.delete`
     * rewrites), so the render is the cached shopper one; without a valid scope it is also cleared in
     * the browser (over the rate it is kept, the next minute works again).
     */
    const draft = request.cookies.has(DRAFT_MODE_COOKIE);
    const scoped = draft && (await draftScoped(request, token));
    const allowed = scoped && draftRenders.allow(token!, Date.now());
    if (draft && !allowed) request.cookies.delete(DRAFT_MODE_COOKIE);
    const hadSession = request.cookies.has(SESSION_COOKIE);
    const response = withComposerHeaders(await route(request, editor), editor);
    /** `route` drops a session the API refused; expire it in the browser with the attributes it was set with. */
    if (hadSession && !request.cookies.has(SESSION_COOKIE)) {
        response.cookies.set(SESSION_COOKIE, "", {
            httpOnly: true,
            sameSite: "lax",
            secure: shopOrigin(request).startsWith("https:"),
            path: "/",
            /** Not `maxAge: 0`: Next repeats a proxy's cookies on the page's response and drops a zero there. */
            expires: new Date(0),
        });
    }
    /** A payable link is a secret: every answer on it, redirects and state pages included, says so. */
    if (salesInvoiceRequest(request.url, routing) !== null) {
        for (const [name, value] of Object.entries(SALES_INVOICE_HEADERS)) response.headers.set(name, value);
    }
    if (draft && !scoped) response.cookies.delete(DRAFT_MODE_COOKIE);
    return response;
}

async function route(request: NextRequest, editor: boolean): Promise<NextResponse> {
    const ref = tenantRefFor(resolveHost(request.headers.get("host"), SHOPS_ROOT));
    if (ref === null) return platformRewrite(request, "not-found");

    const outcome = await lookupTenant(ref);
    if (outcome.status === "unavailable" && outcome.paused) {
        /** The shop's face rides a request header the render trusts only next to the proxy mark. */
        const headers = new Headers(request.headers);
        headers.set(PAUSED_SHOP_HEADER, encodeURIComponent(JSON.stringify(outcome.paused)));
        headers.set(PROXY_MARK_HEADER, proxyMark());
        return NextResponse.rewrite(new URL("/platform/paused", request.url), { request: { headers } });
    }
    if (outcome.status === "unavailable") return platformRewrite(request, "unavailable");
    if (outcome.status !== "ok") return platformRewrite(request, "not-found");

    /**
     * The Composer's canvas always shows the shop's own template, the one being designed: a template
     * preview left in the cookie (from «پیش‌نمایش» in the admin's template picker) would otherwise swap
     * the canvas to a template that can't be edited and leave it loading. Only the canvas render itself
     * (`?_cmp=frame` with an editor session) is exempt: the editor cookie outlives the Composer, so
     * keying this on the cookie alone made every page in that browser ignore template previews.
     */
    const canvas = editor && request.nextUrl.searchParams.get(FRAME_PARAM) === "frame";
    const previewChange = PREVIEW_ENABLED && !canvas ? previewRequest(request.nextUrl.searchParams) : null;
    const previewCookie = PREVIEW_ENABLED && !canvas ? (request.cookies.get(TEMPLATE_PREVIEW_COOKIE)?.value ?? null) : null;
    const template = selectTemplate({
        tenantKey: outcome.tenant.template_key,
        previewKey: previewChange ?? previewCookie,
        allowed: ALLOWED_TEMPLATES,
    });
    if (template === null) return platformRewrite(request, "misrouted");

    /**
     * `/sitemap.xml`, `/robots.txt` and `/blog/feed.xml` are answered by route handlers outside the locale routing
     * (`app/internal/seo/[tenant]/*`), with this shop's tenant headers and the proxy mark.
     */
    const seo = seoRoute(request.nextUrl.pathname);
    if (seo !== null) {
        const headers = new Headers(request.headers);
        headers.set(TENANT_HEADER, ref);
        headers.set(TENANT_DATA_HEADER, encodeURIComponent(JSON.stringify(outcome.tenant)));
        headers.set(PROXY_MARK_HEADER, proxyMark());
        return NextResponse.rewrite(new URL(`/internal/seo/${outcome.tenant.slug}/${seo}`, request.url), {
            request: { headers },
        });
    }

    const intl = handleI18n(request);
    /** A locale redirect (e.g. stripping the default-locale prefix) re-enters the proxy — pass it on. */
    if (intl.headers.has("location")) return withPreviewCookie(intl, previewChange);

    /**
     * An account page for a browser without any session cookie: a 307 to the sign-in before anything
     * renders. Account pages are cached shells whose personal content streams in a hole, which can
     * only redirect after the shell has streamed (`lib/account-gate.ts`).
     */
    const signIn = guestSignInRedirect(request.nextUrl.pathname, request.nextUrl.search, {
        hasSession: Boolean(request.cookies.get(SESSION_COOKIE)?.value),
        locales: routing.locales,
        defaultLocale: routing.defaultLocale,
    });
    if (signIn !== null) {
        const response = NextResponse.redirect(new URL(signIn, shopOrigin(request)), 307);
        response.headers.set("Cache-Control", "private, no-store");
        return withPreviewCookie(response, previewChange);
    }

    /**
     * The sign-in page for a shopper who is already signed in: a 307 to where they were going, before
     * the cached form can show. A session the API refuses is dropped here (this render and the
     * browser), so the form is the answer and no other page keeps taking the shopper for signed in.
     * The Composer's canvas shows the form to everyone: it is the page being designed.
     */
    const session = request.cookies.get(SESSION_COOKIE)?.value;
    const onward =
        session && !canvas && (request.method === "GET" || request.method === "HEAD")
            ? signedInRedirect(request.nextUrl, shopOrigin(request), routing)
            : null;
    if (session && onward !== null) {
        const state = await sessionState(ref, session);
        if (state === "valid") {
            const response = NextResponse.redirect(onward, 307);
            response.headers.set("Cache-Control", "private, no-store");
            return withPreviewCookie(response, previewChange);
        }
        if (state === "expired") request.cookies.delete(SESSION_COOKIE);
    }

    const frame = canvas;
    const page = await pageDecision(request, frame, ref, outcome.tenant.slug);
    const post = page.kind === "pass" ? await postDecision(request, ref, outcome.tenant.slug) : null;
    const decided = post ?? page;
    if (decided.kind === "redirect") {
        /**
         * On the shop's own host (the `Host` the tenant was resolved from): behind the edge,
         * `request.url` names the internal one.
         */
        const response = NextResponse.redirect(new URL(decided.location, shopOrigin(request)), 301);
        response.headers.set("Cache-Control", REDIRECT_CACHE_CONTROL);
        return withPreviewCookie(response, previewChange);
    }
    if (decided.kind === "unavailable") {
        return new NextResponse(null, {
            status: 503,
            headers: { "Retry-After": UNAVAILABLE_RETRY_AFTER, "Cache-Control": "no-store" },
        });
    }
    /**
     * A resolved page renders the internal `/{locale}/pages/{id}`, a resolved blog URL its internal
     * id path; anything else under `/pages/` or `/blog/` the 404.
     */
    const contentPath =
        post === null ? internalPagePath(page, RESERVED_NOT_FOUND_SEGMENT) : internalPostPath(post, RESERVED_NOT_FOUND_SEGMENT);
    /** A payable link `/i/<token>` renders the fixed `/{locale}/i` with the token in the query, never as a segment. */
    const invoice = salesInvoiceRequest(request.url, routing);
    const pageTarget = invoice?.target ?? (contentPath === null ? null : withPathname(request.url, contentPath));
    /** A draft preview is never cached nor indexed, whoever opens it. */
    const preview = post?.kind === "rewrite" && post.preview;

    const ours: Record<string, string> = {
        [TENANT_HEADER]: ref,
        [TENANT_DATA_HEADER]: encodeURIComponent(JSON.stringify(outcome.tenant)),
        [TEMPLATE_HEADER]: template.key,
        /** Proof for the render that these tenant headers are ours, not the browser's. */
        [PROXY_MARK_HEADER]: proxyMark(),
        /**
         * The editor's canvas frame (`?_cmp=frame`) — honoured only with an editor cookie, and always
         * overwritten so a browser can never send its own. The render still validates the session
         * with the API before it shows a draft.
         */
        [COMPOSER_FRAME_HEADER]: frame ? "frame" : "",
        [COMPOSER_VERSION_HEADER]:
            frame && /^\d{1,18}$/.test(request.nextUrl.searchParams.get(FRAME_VERSION_PARAM) ?? "")
                ? request.nextUrl.searchParams.get(FRAME_VERSION_PARAM)!
                : "",
        /** Which kind of version `_cmpv` names: `page` (a content page's) or empty (the design's). */
        [COMPOSER_VERSION_TARGET_HEADER]:
            frame && request.nextUrl.searchParams.get(FRAME_VERSION_TARGET_PARAM) === "page" ? "page" : "",
    };

    /** A prefixed template (or a reserved path) renders from another internal path than next-intl's. */
    const templateTarget =
        buildTemplateRewrite({
            requestUrl: request.url,
            intlRewrite: pageTarget ?? intl.headers.get("x-middleware-rewrite"),
            template,
            tenantSlug: outcome.tenant.slug,
            locales: routing.locales,
            defaultLocale: routing.defaultLocale,
        }) ?? pageTarget;
    if (templateTarget !== null) {
        const response = NextResponse.rewrite(new URL(templateTarget), {
            request: { headers: renderHeaders(request, intl, ours) },
        });
        /**
         * next-intl's hreflang `Link` header always offers every locale. A content page or blog URL
         * leaves it out: its metadata alternates name `en` only when that language exists (a
         * Persian-only post's English URL is canonical to the Persian one), and the header must not
         * contradict them. A payable link is never offered to a crawler at all.
         */
        const link = contentPath === null && invoice === null ? intl.headers.get("link") : null;
        if (link !== null) response.headers.set("link", link);
        for (const cookie of intl.cookies.getAll()) response.cookies.set(cookie);
        if (preview) {
            response.headers.set("Cache-Control", "private, no-store");
            response.headers.set("X-Robots-Tag", "noindex");
        }
        return withPreviewCookie(response, previewChange);
    }

    /**
     * next-intl forwards the request-header set to the render via Next's `x-middleware-*` protocol;
     * append ours to that set. Without an override set, replicate next-intl's decision.
     */
    const overrides = intl.headers.get("x-middleware-override-headers");
    if (overrides !== null) {
        intl.headers.set("x-middleware-override-headers", `${overrides},${Object.keys(ours).join(",")}`);
        for (const [name, value] of Object.entries(ours)) intl.headers.set(`x-middleware-request-${name}`, value);
        return withPreviewCookie(intl, previewChange);
    }

    const requestHeaders = new Headers(request.headers);
    for (const [name, value] of Object.entries(ours)) requestHeaders.set(name, value);
    const rewrite = intl.headers.get("x-middleware-rewrite");
    const response = rewrite
        ? NextResponse.rewrite(new URL(rewrite, request.url), { request: { headers: requestHeaders } })
        : NextResponse.next({ request: { headers: requestHeaders } });
    for (const cookie of intl.cookies.getAll()) response.cookies.set(cookie);
    return withPreviewCookie(response, previewChange);
}

export const config = {
    /**
     * Every route request except Next internals, route handlers under `/api`, the revalidation webhook
     * (`/internal/*`: internal network only, Caddy answers 404 for it on every public host), the platform state
     * pages, the Composer editor (`/__editor`: its own route tree, tenant from the Host), and static files. Only known static extensions are excluded, so a product slug that
     * happens to contain a dot still reaches the shop. Template trees are deliberately NOT excluded,
     * and their prefixes are matched again WITHOUT the static-file exclusion (one entry per
     * `RESERVED_SEGMENTS` value; `proxy-matcher.test.ts` checks the list): the proxy is what keeps them
     * unaddressable from outside, so `/bazaar/<slug>/fa/x.png` must reach it too.
     */
    matcher: [
        "/((?!api|internal/|platform|__editor|_next|_vercel|.*\\.(?:ico|png|jpe?g|gif|svg|webp|avif|txt|xml|webmanifest|js|css|map|woff2?)$).*)",
        "/bazaar",
        "/bazaar/:path*",
        /** The shop's sitemap and robots file (`.xml` / `.txt` are otherwise skipped as static files). */
        "/sitemap.xml",
        "/robots.txt",
        /**
         * Every blog and content page path, static extensions included: the proxy decides each one (the
         * Persian RSS feed, a post, or the 404 for `/en/blog/feed.xml` and any other miss), and a
         * path that skipped it would render with no tenant.
         */
        "/blog/:path*",
        "/:locale/blog/:path*",
        "/pages/:path*",
        "/:locale/pages/:path*",
        /** Payable links, malformed ones that look like a file included: each must resolve a shop and answer its 404. */
        "/i/:path*",
        "/:locale/i/:path*",
    ],
};
