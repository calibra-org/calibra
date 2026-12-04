import type { HttpContext } from "@adonisjs/core/http";

import { recordRecBeacon } from "#services/recs/events_ingest";
import { inactiveResponse, personalRecs } from "#services/recs/personal";
import { popularSearchTerms } from "#services/recs/search_terms";
import { optionalCustomer } from "#services/shopper_context";
import { maybeTenantId } from "#services/tenant_context";
import { recEventsValidator, recsPersonalValidator, searchTermsValidator } from "#validators/storefront/recs_validator";

/**
 * Personal recommendations for the storefront BFF (`docs/recommendations-reference.md`). Both routes
 * sit behind `StorefrontBeaconMiddleware`: only the shop's own server can call them (the edge refuses
 * them on the public API host), so the visitor id they carry is one the storefront minted.
 */
export default class RecsController {
    /**
     * `POST /api/v1/storefront/recs/personal` — one page's personal widgets (Deals for you, the
     * personal offer cards, Related to items you viewed; Phase 2: Popular in your categories, Picked
     * for you, a category page's shortcuts, For your next order). A member is recognised by the
     * forwarded bearer; a guest's seeds are the body. Never cached.
     */
    async personal(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(recsPersonalValidator);
        ctx.response.header("Cache-Control", "private, no-store");
        const widgets = payload.widgets.map((widget) => ({
            key: widget.key,
            count: widget.count,
            keepShopping: widget.keep_shopping,
            dealsCard: widget.deals_card,
            priceBand: widget.price_band,
            categoryId: widget.category_id,
            anchorIds: widget.anchor_ids,
        }));
        if (maybeTenantId() === null) return { data: inactiveResponse(widgets) };
        const customer = await optionalCustomer(ctx);
        const data = await personalRecs({
            page: payload.page,
            visitorId: payload.visitor_id ?? null,
            noTracking: payload.no_tracking === true,
            customerId: customer ? Number(customer.id) : null,
            widgets,
            viewed: (payload.viewed ?? []).map((entry) => ({ id: entry.id, at: entry.at })),
            cart: payload.cart ?? [],
            purchased: payload.purchased ?? [],
            notInterested: payload.not_interested ?? [],
            shownRecent: payload.shown_recent ?? 0,
            locale: ctx.i18n.locale,
            now: new Date(),
        });
        return { data };
    }

    /**
     * `GET /api/v1/storefront/search-terms` — the shop's most searched terms (W14: the no-results page's
     * suggestion chips). Only terms searched 5+ times in 30 days whose latest day found results; never
     * anything about a shopper. Public, cached an hour.
     */
    async searchTerms(ctx: HttpContext) {
        const { limit } = await ctx.request.validateUsing(searchTermsValidator);
        if (maybeTenantId() === null) return { data: [] };
        return { data: await popularSearchTerms(limit ?? 8) };
    }

    /**
     * `POST /api/v1/storefront/rec-events` — impressions, clicks, adds, the visit's arm and adds to
     * cart. Always `204`; a request without a shop is dropped silently.
     */
    async events(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(recEventsValidator);
        if (maybeTenantId() === null) return ctx.response.noContent();
        const customer = await optionalCustomer(ctx);
        await recordRecBeacon({
            visitorId: payload.visitor_id ?? null,
            customerId: customer ? Number(customer.id) : null,
            noTracking: payload.no_tracking === true,
            eligibleHint: payload.arm ? payload.arm.eligible : null,
            impressions: payload.impressions ?? [],
            events: (payload.events ?? []).map((event) => ({
                kind: event.kind,
                widget: event.widget,
                source: event.source,
                variant: event.variant,
                productId: event.product_id,
                position: event.position ?? null,
                requestId: event.request_id ?? null,
            })),
            cartAdds: payload.cart_adds ?? 0,
            now: new Date(),
        });
        return ctx.response.noContent();
    }
}
