import type { HttpContext } from "@adonisjs/core/http";

import { withoutField } from "#lib/table_view/without_field";
import ProductReview from "#models/product_review";
import { recordAudit } from "#services/admin_audit_log_service";
import { productSummaries } from "#services/catalog/product_summaries";
import { adminReviewsView } from "#table_views/admin/reviews";
import { collection, resource } from "#transformers/api_envelope";
import ProductReviewTransformer from "#transformers/product_review_transformer";
import { moderateReviewValidator } from "#validators/catalog/review_validator";

/** Strict mode: any non-TableView query key returns 422. */
const adminReviewsListValidator = adminReviewsView.compileStrict();

export default class AdminReviewsController {
    /**
     * `GET /admin/reviews`: a page of reviews, each with its product's names, slugs and thumbnail
     * (`product`), read in one extra statement for the whole page.
     */
    async index(ctx: HttpContext) {
        const parsed = await adminReviewsListValidator.validate(ctx.request.qs());
        const { data: rows, meta } = await adminReviewsView.run<ProductReview>(ProductReview.query(), parsed);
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
        const builder = adminReviewsView.applyFilters(ProductReview.query(), withoutField(parsed, "status"));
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
