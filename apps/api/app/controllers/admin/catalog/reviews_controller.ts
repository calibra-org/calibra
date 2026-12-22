import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import { withoutField } from "#lib/table_view/without_field";
import ProductReview from "#models/product_review";
import { recordAudit } from "#services/admin_audit_log_service";
import { productSummaries } from "#services/catalog/product_summaries";
import { toCsvLines, UTF8_BOM } from "#services/order_export/orders_csv";
import { adminReviewsListValidator, searchedReviews } from "#services/reviews/admin_reviews_query";
import { REVIEW_CSV_COLUMNS, reviewToCsvRow } from "#services/reviews/reviews_csv";
import { adminReviewsView } from "#table_views/admin/reviews";
import { collection, resource } from "#transformers/api_envelope";
import ProductReviewTransformer from "#transformers/product_review_transformer";
import { moderateReviewValidator } from "#validators/catalog/review_validator";

/** The most reviews one file holds, and how many are read at a time. Settable so a spec can lower the ceiling. */
export const reviewExportSettings = { maxRows: 50_000, pageSize: 1_000 };

export default class AdminReviewsController {
    /**
     * `GET /admin/reviews`: a page of reviews, each with its product's names, slugs and thumbnail
     * (`product`), read in one extra statement for the whole page.
     */
    async index(ctx: HttpContext) {
        const parsed = await adminReviewsListValidator.validate(ctx.request.qs());
        const { data: rows, meta } = await adminReviewsView.run<ProductReview>(searchedReviews(parsed.q), parsed);
        const products = await productSummaries(rows.map((row) => Number(row.productId)));
        for (const row of rows) row.$extras.product = products.get(Number(row.productId)) ?? null;
        const { data } = await collection<unknown>(ProductReviewTransformer.transform(rows).useVariant("forAdmin"));
        return { data, meta };
    }

    /**
     * `GET /admin/reviews/counts`: how many reviews each status tab holds, in one `GROUP BY`. `any`
     * follows the list's "All" tab, which leaves out the trash. Takes the list's `filter[]` /
     * `filterOr[]`, so a list scoped to one product (`filter[]=product_id:in:12`) counts that
     * product's reviews; a `status` filter is ignored, since the tabs are the statuses.
     */
    async counts(ctx: HttpContext) {
        const parsed = await adminReviewsListValidator.validate(ctx.request.qs());
        const builder = adminReviewsView.applyFilters(searchedReviews(parsed.q), withoutField(parsed, "status"));
        const rows = (await builder.groupBy("status").select("status").count("* as count").pojo()) as {
            status: string;
            count: string | number;
        }[];
        const counts = { any: 0, pending: 0, approved: 0, spam: 0, trash: 0 };
        for (const row of rows) {
            const n = Number(row.count);
            if (row.status in counts) counts[row.status as keyof typeof counts] = n;
            if (row.status !== "trash") counts.any += n;
        }
        return { data: counts };
    }

    /**
     * `GET /admin/reviews/export`: the list on screen as a CSV (same filters, search and sort; `page`
     * and `limit` are ignored). Without a `status` filter the trash is left out, like the "All" tab.
     * Above {@link reviewExportSettings.maxRows} it answers 409 `E_EXPORT_TOO_LARGE` with the count.
     */
    async export(ctx: HttpContext) {
        const parsed = await adminReviewsListValidator.validate(ctx.request.qs());
        const statusFiltered = Object.keys(parsed.filter ?? {}).includes("status");
        const read = (page: number) => {
            const query = searchedReviews(parsed.q);
            if (!statusFiltered) query.whereNot("product_reviews.status", "trash");
            return adminReviewsView.run<ProductReview>(query, { ...parsed, page, limit: reviewExportSettings.pageSize });
        };
        const label = (key: string) => ctx.i18n.t(`messages.reviews_export.${key}`);
        const labels = {
            locale: ctx.i18n.locale,
            status: (status: string) => label(`status.${status}`),
            yes: label("yes"),
            no: label("no"),
        };

        const first = await read(1);
        if (first.meta.total > reviewExportSettings.maxRows) {
            return ctx.response.status(409).json({
                errors: [
                    {
                        message: label("too_large"),
                        code: "E_EXPORT_TOO_LARGE",
                        total: first.meta.total,
                        max_rows: reviewExportSettings.maxRows,
                    },
                ],
            });
        }

        const rows: Record<string, string | number>[] = [];
        for (let page = 1; page <= Math.max(1, first.meta.lastPage); page++) {
            const { data } = page === 1 ? first : await read(page);
            const products = await productSummaries(data.map((review) => Number(review.productId)));
            for (const review of data) {
                const row = reviewToCsvRow(review, products.get(Number(review.productId)), labels);
                rows.push(Object.fromEntries(REVIEW_CSV_COLUMNS.map((column) => [label(`columns.${column}`), row[column]])));
            }
        }

        await recordAudit({
            ctx,
            action: "reviews.exported",
            entityKind: "product_review",
            entityId: null,
            payload: { rows: rows.length, filter: parsed.filter ?? [], q: parsed.q ?? null },
        });

        const stamp = DateTime.now().setZone("Asia/Tehran").toFormat("yyyyLLdd-HHmm");
        ctx.response.header("Content-Type", "text/csv; charset=utf-8");
        ctx.response.header("Content-Disposition", `attachment; filename="reviews-${stamp}.csv"`);
        ctx.response.header("X-Export-Total", String(rows.length));
        return (
            UTF8_BOM +
            toCsvLines(
                REVIEW_CSV_COLUMNS.map((column) => label(`columns.${column}`)),
                rows,
            )
        );
    }

    async update(ctx: HttpContext) {
        const row = await ProductReview.find(ctx.params.id);
        if (!row) return ctx.response.status(404).json({ error: "review_not_found" });
        const payload = await ctx.request.validateUsing(moderateReviewValidator);
        const from = row.status;
        if (from !== payload.status) {
            row.status = payload.status;
            await row.save();
            await recordAudit({
                ctx,
                action: "review.status.update",
                entityKind: "product_review",
                entityId: Number(row.id),
                payload: { from, to: payload.status },
            });
        }
        return resource(ProductReviewTransformer.transform(row).useVariant("forAdmin"));
    }

    async destroy(ctx: HttpContext) {
        const row = await ProductReview.find(ctx.params.id);
        if (!row) return ctx.response.status(404).json({ error: "review_not_found" });
        await row.delete();
        await recordAudit({ ctx, action: "review.delete", entityKind: "product_review", entityId: Number(row.id) });
        return ctx.response.status(204);
    }
}
