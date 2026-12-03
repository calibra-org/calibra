import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import {
    type AudienceTableOptions,
    audienceInterval,
    computeAudiencePages,
    computeAudienceSources,
    computeAudienceWindow,
    type DayRange,
    toDayRange,
} from "#services/audience/report";
import { computeVitalsReport } from "#services/audience/vitals_report";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { getOrSetReport } from "#services/reports/report_cache";
import { parseComparePeriod } from "#services/reports/report_period";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import {
    adminAudienceTableValidator,
    adminAudienceVitalsValidator,
    adminReportStatsValidator,
} from "#validators/admin/report_validator";

const TABLE_PAGE_LIMIT = 25;
const CSV_ROW_CAP = 10_000;

/**
 * Analytics → Audience: who visits the shop (device, OS, browser, screen, language, guest or
 * member, new or returning), where they come from, where they land and how each slice converts.
 * Reads the `analytics_daily` rollup (see `#services/audience/report`); cached per window under the
 * `adminAudience` tag, which the `audience-rollup` schedule busts whenever it rewrites the shop's
 * rows — a 2-minute TTL is only the backstop. `?fresh=1` recomputes from the rollup
 * ({@link getOrSetReport}); it does not run the rollup, so `rolled_up_at` only moves with the schedule.
 */
export default class AudienceReportController {
    /** Totals, trend, every breakdown and the guest / member × device segments, with an optional comparison. */
    async overview(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminReportStatsValidator);
        const range = this.range(payload.date_from, payload.date_to);
        const unit = audienceInterval(range, payload.interval ?? null);
        const comparePeriod = parseComparePeriod(payload.compare_from, payload.compare_to);
        const compare: DayRange | null = comparePeriod ? { from: comparePeriod.from, to: comparePeriod.to } : null;
        const calendar = payload.calendar ?? "jalali";
        const tenantId = currentTenantId();

        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(
                tenantId,
                "audience",
                { from: range.from, to: range.to, unit, calendar, cf: compare?.from ?? null, ct: compare?.to ?? null },
                "any",
            ),
            ttl: "2m",
            grace: "1h",
            tags: [CacheTags.adminAudience(tenantId)],
            factory: async () => {
                const current = await computeAudienceWindow(range, unit, calendar);
                const comparison = compare ? await computeAudienceWindow(compare, unit, calendar) : null;
                return {
                    ...current,
                    comparison: comparison ? { totals: comparison.totals, intervals: comparison.intervals } : null,
                    has_data: current.totals.sessions > 0,
                    generated_at: DateTime.utc().toISO(),
                };
            },
        });
    }

    /** Traffic sources by name, with category, visits, share, bounce and conversion. `format=csv` downloads. */
    async sources(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminAudienceTableValidator);
        const range = this.range(payload.date_from, payload.date_to);
        const options = this.tableOptions(payload);
        if (payload.format === "csv") {
            const result = await computeAudienceSources(range, { ...options, page: 1, limit: CSV_ROW_CAP });
            return this.csv(
                ctx,
                "audience-sources",
                result.data.map(({ key: _key, ...row }) => row),
            );
        }
        return this.cached(ctx, "audience-sources", range, options, null, () => computeAudienceSources(range, options));
    }

    /** Landing pages (`kind=landing`, default) or every page viewed (`kind=page`). `format=csv` downloads. */
    async pages(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminAudienceTableValidator);
        const range = this.range(payload.date_from, payload.date_to);
        const kind = payload.kind ?? "landing";
        const options = this.tableOptions(payload);
        if (payload.format === "csv") {
            const result = await computeAudiencePages(range, kind, { ...options, page: 1, limit: CSV_ROW_CAP });
            return this.csv(
                ctx,
                `audience-${kind}-pages`,
                result.data.map(({ key: _key, ...row }) => row),
            );
        }
        return this.cached(ctx, `audience-pages-${kind}`, range, options, kind, () => computeAudiencePages(range, kind, options));
    }

    /**
     * The Speed card: real-user Web Vitals over the window — p75 per metric with its rating and the
     * previous window's p75, good / needs-improvement / poor counts, per device and page type, the
     * worst pages and the daily p75 trend. Same caching as the other Audience reads (the rollup
     * busts `adminAudience`).
     */
    async vitals(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminAudienceVitalsValidator);
        const range = this.range(payload.date_from, payload.date_to);
        const tenantId = currentTenantId();
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(tenantId, "audience-vitals", { ...range }, "any"),
            ttl: "2m",
            grace: "1h",
            tags: [CacheTags.adminAudience(tenantId)],
            factory: async () => ({
                ...(await computeVitalsReport(currentTrx(), Number(tenantId), range)),
                generated_at: DateTime.utc().toISO(),
            }),
        });
    }

    private cached<T>(
        ctx: HttpContext,
        scope: string,
        range: DayRange,
        options: AudienceTableOptions,
        kind: string | null,
        factory: () => Promise<T>,
    ) {
        const tenantId = currentTenantId();
        return getOrSetReport(ctx, {
            key: CacheKeys.admin.report(tenantId, scope, { ...range, ...options, kind }, "any"),
            ttl: "2m",
            grace: "1h",
            tags: [CacheTags.adminAudience(tenantId)],
            factory,
        });
    }

    private tableOptions(payload: {
        order_by?: AudienceTableOptions["orderBy"];
        order_dir?: "asc" | "desc";
        page?: number;
        limit?: number;
    }): AudienceTableOptions {
        return {
            orderBy: payload.order_by ?? "sessions",
            orderDir: payload.order_dir ?? "desc",
            page: payload.page ?? 1,
            limit: payload.limit ?? TABLE_PAGE_LIMIT,
        };
    }

    private range(fromStr: string, toStr: string): DayRange {
        const range = toDayRange(fromStr, toStr);
        if (!range) throw new Exception("Invalid date range", { status: 422, code: "E_INVALID_REPORT_RANGE" });
        return range;
    }

    /** CSV download with a BOM (Excel opens Persian paths correctly). Headers are the row keys. */
    private csv(ctx: HttpContext, filename: string, rows: Record<string, unknown>[]) {
        const headers = rows.length > 0 ? Object.keys(rows[0]!) : [];
        const escapeCell = (value: unknown): string => {
            const cell = value === null || value === undefined ? "" : String(value);
            return /[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
        };
        const lines = [headers.join(","), ...rows.map((row) => headers.map((h) => escapeCell(row[h])).join(","))];
        ctx.response.header("Content-Type", "text/csv; charset=utf-8");
        ctx.response.header("Content-Disposition", `attachment; filename="${filename}.csv"`);
        return `﻿${lines.join("\n")}`;
    }
}
