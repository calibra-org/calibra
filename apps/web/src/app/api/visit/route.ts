import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";

import { clientIpOf } from "#/composer/runtime/bff";
import { apiServer } from "#/lib/api";
import {
    BEACON_SIGNATURE_HEADER,
    BeaconRateLimiter,
    beaconSignature,
    isSameOriginJson,
    readVisitorId,
    signVisitorId,
} from "#/lib/audience/beacon-guard";
import { buildRecEvents, isRecsBeacon } from "#/lib/audience/recs-beacon";
import { isStaffDevice, STAFF_DEVICE_COOKIE } from "#/lib/audience/staff-device";
import {
    type BeaconBody,
    buildVisit,
    buildVitals,
    isVitalsBeacon,
    newVisitorId,
    prefersNoTracking,
    VISITOR_COOKIE,
    VISITOR_COOKIE_MAX_AGE,
} from "#/lib/audience/visit";

/** Beacons per client address per minute (this process). */
const perAddress = new BeaconRateLimiter();

/** The API's signature header for a forwarded body (`null` = no shared secret, nothing is forwarded). */
function signed(payload: object): { params: { header: { [BEACON_SIGNATURE_HEADER]: string } } } | null {
    const header = beaconSignature(JSON.stringify(payload), Math.floor(Date.now() / 1000));
    return header ? { params: { header: { [BEACON_SIGNATURE_HEADER]: header } } } : null;
}

/**
 * `POST /api/visit` — the first-party Audience beacon (`lib/audience/beacon.tsx`). Two kinds:
 *
 * - a **pageview** (no `k`): classified here, on the shop's own server (device / OS / browser from
 *   Client Hints + UA, traffic source from referrer + UTM, language from `Accept-Language`, member
 *   from the session cookie the API client forwards), forwarded to `POST /storefront/visits`;
 * - a **Web Vitals batch** (`k: "v"`, `lib/audience/vitals.ts`): the page's LCP / INP / CLS / FCP /
 *   TTFB, device-classified the same way and forwarded to `POST /storefront/vitals`;
 * - a **recommendation beacon** (`k: "r"`, `lib/recs/measure.ts`): impressions, clicks, adds and the
 *   visit's experiment arm, forwarded to `POST /storefront/rec-events`.
 *
 * Both keep the visitor cookie (`<id>.<mac>`: an id this server minted, `beacon-guard.ts`), and the
 * forward is signed for the API (`x-raayti-beacon`), which refuses anything else. Same-origin JSON
 * only, and a per-address budget a minute. Nothing third-party, and the API never sees an IP, the UA
 * (beyond a bot re-check) or the referrer URL.
 *
 * A staff device (the browser the shop owner opened the editor in) is dropped before anything else.
 *
 * Always `204` and never an error the page could notice: a dropped or failed beacon costs nothing.
 */
export async function POST(request: NextRequest) {
    const done = new NextResponse(null, { status: 204 });
    /** JSON from the shop's own page only: a cross-site page can't send JSON without a CORS preflight, and a script sends no `Sec-Fetch-Site`. */
    if (!isSameOriginJson(request.headers.get("content-type"), request.headers.get("sec-fetch-site"))) return done;
    if (!perAddress.allow(clientIpOf(request.headers) ?? "unknown", Date.now())) return done;

    try {
        const body = (await request.json()) as unknown;
        const store = await cookies();
        /** The owner's own browser (marked at the editor handoff, D21): never counted anywhere. */
        if (isStaffDevice(store.get(STAFF_DEVICE_COOKIE)?.value, request.headers.get("host"))) return done;
        const existing = readVisitorId(store.get(VISITOR_COOKIE)?.value);
        const visitorId = existing ?? newVisitorId();
        const get = (name: string) => request.headers.get(name);

        /** Mint the visitor cookie only for a beacon that is actually recorded. */
        const keepVisitor = () => {
            if (visitorId === existing) return;
            const secure = (request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol).startsWith("https");
            store.set(VISITOR_COOKIE, signVisitorId(visitorId), {
                httpOnly: true,
                sameSite: "lax",
                secure,
                path: "/",
                ...(prefersNoTracking(get) ? {} : { maxAge: VISITOR_COOKIE_MAX_AGE }),
            });
        };

        /** Recommendations (`k: "r"`): impressions, clicks, adds, the arm. Never mints a visitor cookie. */
        if (isRecsBeacon(body)) {
            const decision = buildRecEvents({ body, get, visitorId: existing });
            if (decision.kind === "drop") return done;
            const signature = signed(decision.payload);
            if (!signature) return done;
            const api = await apiServer({ tenantFromHost: true });
            await api.storefront.POST("/api/v1/storefront/rec-events", { body: decision.payload, ...signature });
            return done;
        }

        if (isVitalsBeacon(body)) {
            const decision = buildVitals({ body, get, visitorId });
            if (decision.kind === "drop") return done;
            const signature = signed(decision.payload);
            if (!signature) return done;
            keepVisitor();
            const api = await apiServer({ tenantFromHost: true });
            await api.storefront.POST("/api/v1/storefront/vitals", { body: decision.payload, ...signature });
            return done;
        }

        const decision = buildVisit({ body: body as BeaconBody, get, visitorId, shopHost: request.headers.get("host") });
        if (decision.kind === "drop") return done;
        const signature = signed(decision.payload);
        if (!signature) return done;
        keepVisitor();
        const api = await apiServer({ tenantFromHost: true });
        await api.storefront.POST("/api/v1/storefront/visits", { body: decision.payload, ...signature });
    } catch {
        /** Analytics never bothers the shopper: a failed forward is a lost pageview, nothing more. */
    }
    return done;
}
