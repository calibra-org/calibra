import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";

import { apiServer } from "#/lib/api";
import {
    type BeaconBody,
    buildVisit,
    buildVitals,
    isVisitorId,
    isVitalsBeacon,
    newVisitorId,
    prefersNoTracking,
    VISITOR_COOKIE,
    VISITOR_COOKIE_MAX_AGE,
} from "#/lib/audience/visit";

/**
 * `POST /api/visit` — the first-party Audience beacon (`lib/audience/beacon.tsx`). Two kinds:
 *
 * - a **pageview** (no `k`): classified here, on the shop's own server (device / OS / browser from
 *   Client Hints + UA, traffic source from referrer + UTM, language from `Accept-Language`, member
 *   from the session cookie the API client forwards), forwarded to `POST /storefront/visits`;
 * - a **Web Vitals batch** (`k: "v"`, `lib/audience/vitals.ts`): the page's LCP / INP / CLS / FCP /
 *   TTFB, device-classified the same way and forwarded to `POST /storefront/vitals`.
 *
 * Both keep the visitor cookie. Nothing third-party, and the API never sees an IP, the UA (beyond a
 * bot re-check) or the referrer URL.
 *
 * Always `204` and never an error the page could notice: a dropped or failed beacon costs nothing.
 */
export async function POST(request: NextRequest) {
    const done = new NextResponse(null, { status: 204 });
    /** JSON only, same-origin only: a cross-site page can't send JSON without a CORS preflight, so it can't forge visits. */
    if (!request.headers.get("content-type")?.startsWith("application/json")) return done;
    const site = request.headers.get("sec-fetch-site");
    if (site !== null && site !== "same-origin") return done;

    try {
        const body = (await request.json()) as unknown;
        const store = await cookies();
        const existing = store.get(VISITOR_COOKIE)?.value;
        const visitorId = isVisitorId(existing) ? existing : newVisitorId();
        const get = (name: string) => request.headers.get(name);

        /** Mint the visitor cookie only for a beacon that is actually recorded. */
        const keepVisitor = () => {
            if (visitorId === existing) return;
            const secure = (request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol).startsWith("https");
            store.set(VISITOR_COOKIE, visitorId, {
                httpOnly: true,
                sameSite: "lax",
                secure,
                path: "/",
                ...(prefersNoTracking(get) ? {} : { maxAge: VISITOR_COOKIE_MAX_AGE }),
            });
        };

        if (isVitalsBeacon(body)) {
            const decision = buildVitals({ body, get, visitorId });
            if (decision.kind === "drop") return done;
            keepVisitor();
            const api = await apiServer({ tenantFromHost: true });
            await api.storefront.POST("/api/v1/storefront/vitals", { body: decision.payload });
            return done;
        }

        const decision = buildVisit({ body: body as BeaconBody, get, visitorId, shopHost: request.headers.get("host") });
        if (decision.kind === "drop") return done;
        keepVisitor();
        const api = await apiServer({ tenantFromHost: true });
        await api.storefront.POST("/api/v1/storefront/visits", { body: decision.payload });
    } catch {
        /** Analytics never bothers the shopper: a failed forward is a lost pageview, nothing more. */
    }
    return done;
}
