import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";
import { DateTime } from "luxon";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import ProductReview from "#models/product_review";
import { recordAudit } from "#services/admin_audit_log_service";
import { BudgetService } from "#services/ai/budget_service";
import { assertShopperTextSafe } from "#services/ai/dlp";
import { resource } from "#transformers/api_envelope";
import ProductReviewTransformer from "#transformers/product_review_transformer";

const replyValidator = vine.compile(
    vine.object({
        body: vine.string().trim().minLength(1).maxLength(5000),
    }),
);

/**
 * The shop's public reply to a review (one per review). `POST` writes it (create or replace),
 * `PATCH` edits an existing one, `DELETE` removes it. Each returns the review in its admin shape.
 * Saving the same text again is a no-op (no write, no audit row, `replied_at` unchanged). A reply
 * written over MCP passes DLP and is stored as a draft (`reply_draft`).
 */
export default class AdminReviewRepliesController {
    /** POST /api/v1/admin/reviews/:id/reply */
    async store(ctx: HttpContext) {
        const review = await this.find(ctx);
        const { body } = await ctx.request.validateUsing(replyValidator);
        return this.write(ctx, review, body);
    }

    /** PATCH /api/v1/admin/reviews/:id/reply — 404 when the review has no reply yet. */
    async update(ctx: HttpContext) {
        const review = await this.find(ctx);
        if (review.replyBody === null) {
            throw new ResourceNotFoundException(
                ctx.i18n.t("messages.errors.reviews.reply_not_found", {}, "This review has no reply"),
            );
        }
        const { body } = await ctx.request.validateUsing(replyValidator);
        return this.write(ctx, review, body);
    }

    /** DELETE /api/v1/admin/reviews/:id/reply — idempotent; returns the review without a reply. */
    async destroy(ctx: HttpContext) {
        const review = await this.find(ctx);
        if (review.replyBody !== null) {
            await BudgetService.consumeTrash(ctx.mcp);
            review.merge({ replyBody: null, replyAuthorUserId: null, repliedAt: null, replyDraft: false });
            await review.save();
            await recordAudit({ ctx, action: "review.reply.deleted", entityKind: "product_review", entityId: review.id });
        }
        return resource(ProductReviewTransformer.transform(review).useVariant("forAdmin"));
    }

    /**
     * POST /api/v1/admin/reviews/:id/reply/publish — a person publishes an AI app's draft reply
     * (`reply_draft = false`), so shoppers see it. 404 when the review has no reply; publishing a
     * reply that is already public is a no-op (no write, no audit row). Never reachable over MCP.
     */
    async publish(ctx: HttpContext) {
        const review = await this.find(ctx);
        if (review.replyBody === null) {
            throw new ResourceNotFoundException(
                ctx.i18n.t("messages.errors.reviews.reply_not_found", {}, "This review has no reply"),
            );
        }
        if (review.replyDraft) {
            review.replyDraft = false;
            await review.save();
            await recordAudit({ ctx, action: "review.reply.published", entityKind: "product_review", entityId: review.id });
        }
        return resource(ProductReviewTransformer.transform(review).useVariant("forAdmin"));
    }

    private async write(ctx: HttpContext, review: ProductReview, body: string) {
        if (review.replyBody === body) {
            return resource(ProductReviewTransformer.transform(review).useVariant("forAdmin"));
        }
        await assertShopperTextSafe("body", body, review.replyBody, ctx.mcp);
        const action = review.replyBody === null ? "review.reply.created" : "review.reply.updated";
        review.merge({ replyBody: body, replyAuthorUserId: Number(ctx.auth.getUserOrFail().id), repliedAt: DateTime.utc() });
        /** An AI app's reply is a draft until a person publishes it (`docs/mcp.md` §3.4, §7.7). */
        if (ctx.mcp) review.replyDraft = true;
        await review.save();
        await recordAudit({ ctx, action, entityKind: "product_review", entityId: review.id });
        return resource(ProductReviewTransformer.transform(review).useVariant("forAdmin"));
    }

    private async find(ctx: HttpContext): Promise<ProductReview> {
        const review = await ProductReview.find(ctx.params.id);
        if (!review) {
            throw new ResourceNotFoundException(ctx.i18n.t("messages.errors.reviews.not_found", {}, "Review not found"));
        }
        return review;
    }
}
