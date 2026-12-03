import type { HttpContext } from "@adonisjs/core/http";

import { recordVisit } from "#services/audience/visit_ingest";
import { optionalCustomer } from "#services/shopper_context";
import { maybeTenantId } from "#services/tenant_context";
import { visitValidator } from "#validators/storefront/visit_validator";

/**
 * First-party pageview ingestion for the Audience report. Called only by the storefront BFF
 * (`apps/web` `/api/visit`), which classifies the visit and forwards the shopper's bearer when
 * signed in — that is the only way a visit is linked to a customer (the guest / member split).
 *
 * Always `204`: a bot, or a request with no shop, is dropped silently rather than reported, so the
 * endpoint tells a scraper nothing. A malformed payload is a `422` (a BFF bug, not a visitor).
 */
export default class VisitsController {
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(visitValidator);
        if (maybeTenantId() === null) return ctx.response.noContent();

        const customer = await optionalCustomer(ctx);
        await recordVisit({
            visitorId: payload.visitor_id,
            path: payload.path,
            source: payload.source,
            sourceName: payload.source_name ?? null,
            utmCampaign: payload.utm_campaign ?? null,
            device: payload.device,
            os: payload.os,
            browser: payload.browser,
            screenWidth: payload.screen_width ?? null,
            language: payload.language ?? null,
            orderKey: payload.order_key ?? null,
            userAgent: payload.user_agent ?? null,
            productId: payload.product_id ?? null,
            customerId: customer ? Number(customer.id) : null,
        });
        return ctx.response.noContent();
    }
}
