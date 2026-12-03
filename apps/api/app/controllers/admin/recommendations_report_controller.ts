import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import { toDayRange } from "#services/audience/report";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { computeRecsReport } from "#services/recs/report";
import { getOrSetReport } from "#services/reports/report_cache";
import { currentTenantId } from "#services/tenant_context";
import { adminAudienceVitalsValidator } from "#validators/admin/report_validator";

/**
 * Analytics → Recommendations card (`docs/recommendations.md` §6.10, D20): the shop's impressions,
 * clicks, CTR and orders that involved a recommendation, the shop's own estimate only above the
 * minimum sample, and the pooled gain across all shops. Cached per window under `adminRecs`, which
 * the `recs-rollup` schedule busts; the 2-minute TTL is the backstop. `?fresh=1` recomputes.
 */
export default class RecommendationsReportController {
    async show(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminAudienceVitalsValidator);
        const range = toDayRange(payload.date_from, payload.date_to);
        if (!range) throw new Exception("Invalid date range", { status: 422, code: "E_INVALID_REPORT_RANGE" });
        const tenantId = currentTenantId();
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(tenantId, "recommendations", { ...range }, "any"),
            ttl: "2m",
            grace: "1h",
            tags: [CacheTags.adminRecs(tenantId)],
            factory: async () => ({ ...(await computeRecsReport(range)), generated_at: DateTime.utc().toISO() }),
        });
    }
}
