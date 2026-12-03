import { formatDesignTarget, parseDesignTarget } from "@raayti/shared/composer-target";
import { draftMode } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";

import { clientIpOf } from "#/composer/runtime/bff";
import { EDITOR_UI_LOCALE_COOKIE, editorCookie, isSecureRequest } from "#/composer/runtime/editor-cookie";
import { EDITOR_SCOPE_COOKIE, EDITOR_SCOPE_TTL_SECONDS, scopeKey, signEditorScope } from "#/composer/runtime/editor-scope";
import { continueTo, handoffFailed, type Interstitial } from "#/composer/runtime/interstitial";
import { apiOrigin } from "#/lib/api";
import { signStaffDevice, STAFF_DEVICE_COOKIE, STAFF_DEVICE_MAX_AGE } from "#/lib/audience/staff-device";
import { routes } from "#/lib/routes";
import { SHOPS_ROOT, TENANT_HEADER } from "#/lib/tenant/constants";
import { resolveHost, tenantRefFor } from "#/lib/tenant/resolve-host";

/** The `?locale=` / form field the admin passes: the editor's own interface language. */
const LOCALES = new Set(["fa", "en"]);

function respond(view: Interstitial, status = 200): NextResponse {
    return new NextResponse(view.html, { status, headers: view.headers });
}

/**
 * `POST /__editor/start` (form fields `t` = the one-time `cht_…` handoff token, `locale`) — the
 * admin's "Customize shop" launch page posts here. The token is exchanged SERVER-SIDE with the API
 * (the shop comes from this request's Host only) together with the browser's `Origin`: the API
 * accepts it only from this shop's admin origin, so a start link or form that someone forwards from
 * elsewhere cannot sign the recipient's browser in as the sender. The editor session goes into the
 * httpOnly, Secure, SameSite=Strict, host-only editor cookie, and the answer is a small same-origin
 * page that navigates on to `/__editor` (see `interstitial.ts` for why not a redirect). The token
 * travels in the body, never in a URL, so it never reaches access logs or history. Every failure
 * looks the same: "this link has expired".
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
    const form = await request.formData().catch(() => null);
    const rawToken = form?.get("t");
    const token = typeof rawToken === "string" ? rawToken : "";
    const rawLocale = form?.get("locale");
    const locale = typeof rawLocale === "string" && LOCALES.has(rawLocale) ? rawLocale : "fa";
    const origin = request.headers.get("origin");
    const tenant = tenantRefFor(resolveHost(request.headers.get("host"), SHOPS_ROOT));
    if (!tenant || !origin || !/^cht_[A-Za-z0-9_-]{43}$/.test(token)) return respond(handoffFailed(), 400);

    let exchanged: { session_token: string; page: string } | null = null;
    try {
        const ip = clientIpOf(request.headers);
        const res = await fetch(`${apiOrigin()}/api/v1/composer/sessions`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                accept: "application/json",
                [TENANT_HEADER]: tenant,
                ...(ip ? { "x-forwarded-for": ip } : {}),
            },
            body: JSON.stringify({ token, origin }),
            cache: "no-store",
            signal: AbortSignal.timeout(10_000),
        });
        if (res.status === 201) exchanged = ((await res.json()) as { data: { session_token: string; page: string } }).data;
    } catch {
        exchanged = null;
    }
    if (!exchanged) return respond(handoffFailed(), 410);

    /**
     * Draft Mode for this shop host: in the editor's browser every cached loader re-runs and stores
     * nothing, so the canvas frame, version previews and the editor's own browsing never read a
     * shopper's cache entry and never write one (the proxy honours it only next to the editor cookie).
     */
    (await draftMode()).enable();
    /** A fixed page or `page:<id>` (a content page); anything else opens the home page. */
    const page = formatDesignTarget(parseDesignTarget(exchanged.page) ?? { kind: "fixed", key: "home" });
    const response = respond(continueTo(routes.editor.generate(undefined, { page })));
    const secure = isSecureRequest(request.headers.get("x-forwarded-proto"));
    const { name, ...attributes } = editorCookie(secure);
    response.cookies.set(name, exchanged.session_token, attributes);
    /** Binds Draft Mode to this host and this editor session (`editor-scope.ts`): the proxy checks it. */
    const scope = await signEditorScope({
        host: request.headers.get("host") ?? "",
        token: exchanged.session_token,
        nowSeconds: Math.floor(Date.now() / 1000),
        key: await scopeKey(),
    });
    response.cookies.set(EDITOR_SCOPE_COOKIE, scope, {
        httpOnly: true,
        secure,
        sameSite: "strict",
        path: "/",
        maxAge: EDITOR_SCOPE_TTL_SECONDS,
    });
    /**
     * Marks this browser as a staff device of this shop (D21, `lib/audience/staff-device.ts`): its
     * beacons never reach Audience or best sellers again, and its orders are stamped as staff orders.
     */
    response.cookies.set(STAFF_DEVICE_COOKIE, signStaffDevice(request.headers.get("host") ?? "", Math.floor(Date.now() / 1000)), {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        maxAge: STAFF_DEVICE_MAX_AGE,
    });
    /** The editor's interface language (the admin's), read by the `/__editor` layout. Not a secret. */
    response.cookies.set(EDITOR_UI_LOCALE_COOKIE, locale, {
        path: routes.editor.generate(),
        sameSite: "lax",
        secure,
        httpOnly: true,
        maxAge: 8 * 60 * 60,
    });
    return response;
}

/** A start link opened directly (GET) never signs anyone in: only the admin's launch page may. */
export function GET(): NextResponse {
    return respond(handoffFailed(), 410);
}
