import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import { type DayRange, toDayRange } from "#services/audience/report";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { computeRecsReport } from "#services/recs/report";
import { computeRecsTopProducts, computeRecsWidgetsReport } from "#services/recs/report_widgets";
import { computeSearchTermsReport } from "#services/recs/search_terms";
import { getOrSetReport } from "#services/reports/report_cache";
import { currentTenantId } from "#services/tenant_context";
import { adminAudienceVitalsValidator } from "#validators/admin/report_validator";

async function rangeOf(ctx: HttpContext): Promise<DayRange> {
    const payload = await ctx.request.validateUsing(adminAudienceVitalsValidator);
    const range = toDayRange(payload.date_from, payload.date_to);
    if (!range) throw new Exception("Invalid date range", { status: 422, code: "E_INVALID_REPORT_RANGE" });
    return range;
}

/**
 * Analytics → Recommendations (`docs/recommendations-reference.md`, D20). Every read is cached per
 * window under `adminRecs`, which the `recs-rollup` schedule busts; the 2-minute TTL is the
 * backstop. `?fresh=1` recomputes.
 *
 * - `show`: the headline (Deals for you's numbers and the personalization state). Also the
 *   Audience card. Descriptive numbers only: nothing about the experiment, its holdout, the measured
 *   gain or other shops ever reaches a shop.
 * - `widgets`: every widget's numbers, the totals across widgets, the daily series, data maturity.
 * - `products`: the most clicked recommended products.
 * - `searchTerms`: the shop's most searched terms and how often they found nothing (Phase 2).
 */
export default class RecommendationsReportController {
    async show(ctx: HttpContext) {
        const range = await rangeOf(ctx);
        const tenantId = currentTenantId();
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(tenantId, "recommendations", { ...range }, "any"),
            ttl: "2m",
            grace: "1h",
            tags: [CacheTags.adminRecs(tenantId)],
            factory: async () => ({ ...(await computeRecsReport(range)), generated_at: DateTime.utc().toISO() }),
        });
    }

    async widgets(ctx: HttpContext) {
        const range = await rangeOf(ctx);
        const tenantId = currentTenantId();
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(tenantId, "recommendations_widgets", { ...range }, "any"),
            ttl: "2m",
            grace: "1h",
            tags: [CacheTags.adminRecs(tenantId)],
            factory: async () => ({ ...(await computeRecsWidgetsReport(range)), generated_at: DateTime.utc().toISO() }),
        });
    }

    async products(ctx: HttpContext) {
        const range = await rangeOf(ctx);
        const tenantId = currentTenantId();
        const locale = ctx.i18n.locale;
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(tenantId, "recommendations_products", { ...range }, locale),
            ttl: "2m",
            grace: "1h",
            tags: [CacheTags.adminRecs(tenantId)],
            factory: async () => ({
                range,
                data: await computeRecsTopProducts(range, locale),
                generated_at: DateTime.utc().toISO(),
            }),
        });
    }

    async searchTerms(ctx: HttpContext) {
        const range = await rangeOf(ctx);
        const tenantId = currentTenantId();
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(tenantId, "recommendations_search_terms", { ...range }, "any"),
            ttl: "5m",
            grace: "1h",
            tags: [CacheTags.adminRecs(tenantId)],
            factory: async () => ({ ...(await computeSearchTermsReport(range)), generated_at: DateTime.utc().toISO() }),
        });
    }
}
