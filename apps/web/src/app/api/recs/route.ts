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
} from "#/lib/audience/beacon-guard";
import { isBotUserAgent, isPrefetchRequest } from "#/lib/audience/user-agent";
import { prefersNoTracking, VISITOR_COOKIE } from "#/lib/audience/visit";
import { PRIVATE_NO_STORE, requestLocale } from "#/lib/bff-route";
import { toCardProduct } from "#/lib/client/card-product";
import { sanitizeRecsBody } from "#/lib/recs/request";

/** The BFF never waits longer than this for the API: the public fallback simply stays (§6.8). */
const API_BUDGET_MS = 300;

const EMPTY = () => NextResponse.json({ data: null }, { headers: PRIVATE_NO_STORE });

/** Personal requests per client address a minute (this process): one per page view is the norm. */
const RECS_PER_ADDRESS_PER_MINUTE = 30;
const perAddress = new BeaconRateLimiter(RECS_PER_ADDRESS_PER_MINUTE);

/**
 * `POST /api/recs?locale=…` — the page's one batched personal request (`docs/recommendations.md`
 * §6.6–6.8, D8). The browser sends the widgets its page holds and the seeds it keeps (viewed list,
 * cart ids, the device's purchases) in the BODY, never in a URL, so no access log sees them. This
 * handler adds the signed visitor id (the experiment arm's subject, never minted here) and whether
 * the visitor sends GPC / DNT, signs the body for the API and forwards it with the shopper's bearer
 * (a member's history is read on the API). Crawlers, prefetches and malformed bodies get
 * `{ data: null }`, as does a slow or failed API: the page keeps its public fallback. A client address
 * over its per-minute budget gets the same answer before anything is signed (the API keeps its own
 * per-visitor budget too).
 *
 * Personal: `private, no-store`, never in a shared cache.
 */
export async function POST(request: NextRequest) {
    if (!isSameOriginJson(request.headers.get("content-type"), request.headers.get("sec-fetch-site"))) return EMPTY();
    if (!perAddress.allow(clientIpOf(request.headers) ?? "unknown", Date.now())) return EMPTY();
    const get = (name: string) => request.headers.get(name);
    if (isPrefetchRequest(get) || isBotUserAgent(get("user-agent") ?? "")) return EMPTY();
    const locale = requestLocale(request);
    try {
        const body = sanitizeRecsBody(await request.json());
        if (!body) return EMPTY();
        const visitorId = readVisitorId((await cookies()).get(VISITOR_COOKIE)?.value);
        const payload = {
            ...body,
            ...(visitorId ? { visitor_id: visitorId } : {}),
            ...(prefersNoTracking(get) ? { no_tracking: true } : {}),
        };
        const signature = beaconSignature(JSON.stringify(payload), Math.floor(Date.now() / 1000));
        if (!signature) return EMPTY();
        const api = await apiServer({ locale, tenantFromHost: true });
        const { data } = await api.storefront.POST("/api/v1/storefront/recs/personal", {
            body: payload,
            params: { header: { [BEACON_SIGNATURE_HEADER]: signature } },
            signal: AbortSignal.timeout(API_BUDGET_MS),
        });
        if (!data) return EMPTY();
        const recs = data.data;
        return NextResponse.json(
            {
                data: {
                    ...recs,
                    widgets: recs.widgets.map((widget) => ({
                        ...widget,
                        items: widget.items.map((item) => ({ ...item, product: toCardProduct(item.product) })),
                        ...(widget.cards
                            ? {
                                  cards: widget.cards.map((card) => ({
                                      ...card,
                                      items: card.items.map((item) => ({ ...item, product: toCardProduct(item.product) })),
                                      categories: card.categories.map((tile) => ({
                                          ...tile,
                                          product: toCardProduct(tile.product),
                                      })),
                                  })),
                              }
                            : {}),
                    })),
                },
            },
            { headers: PRIVATE_NO_STORE },
        );
    } catch {
        return EMPTY();
    }
}
