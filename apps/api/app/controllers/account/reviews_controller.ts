import type { HttpContext } from "@adonisjs/core/http";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";

import { OrderStatus } from "#enums/order_status";
import { AccountRuleException } from "#exceptions/domain_exceptions";
import OrderLineItem from "#models/order_line_item";
import Product from "#models/product";
import ProductReview from "#models/product_review";
import { numericParam, requireShopper } from "#services/account/shopper";
import { notifyAdmins } from "#services/notifications/admin_notifier";
import { accountReviewsView, type AccountReviewsViewQuery } from "#table_views/account/reviews";
import AccountReviewTransformer, { productCard } from "#transformers/account_review_transformer";
import {
    accountReviewCreateValidator,
    accountReviewListValidator,
    accountReviewUpdateValidator,
} from "#validators/account/review_validator";

const MESSAGES_PREFIX = "messages.account_validator";

/** Most "awaiting your review" products returned at once. */
const AWAITING_LIMIT = 30;

/** Moderation statuses behind each shopper-facing tab. */
const TAB_STATUSES: Record<"pending" | "approved" | "rejected", string[]> = {
    pending: ["pending"],
    approved: ["approved"],
    rejected: ["spam", "trash"],
};

function withProductCard(query: ModelQueryBuilderContract<typeof ProductReview, ProductReview>) {
    return query.preload("product", (product) =>
        product.preload("translations").preload("images", (images) => images.preload("media")),
    );
}

/**
 * `/api/v1/account/reviews` — the shopper's own reviews (status, edit/delete while pending) and
 * "awaiting your review": products from delivered orders they haven't reviewed yet. Reviews written
 * here carry `customer_id` and are marked verified when the shopper actually received the product.
 */
export default class AccountReviewsController {
    async index(ctx: HttpContext) {
        const { customer } = await requireShopper(ctx);
        const parsed = (await accountReviewListValidator.validate(ctx.request.qs())) as AccountReviewsViewQuery & {
            tab?: keyof typeof TAB_STATUSES;
        };
        const builder = withProductCard(ProductReview.query().where("customer_id", Number(customer.id)));
        if (parsed.tab) builder.whereIn("status", TAB_STATUSES[parsed.tab]);
        const { data, meta } = await accountReviewsView.run<ProductReview>(builder, parsed);
        return { data: data.map((row) => new AccountReviewTransformer(row, ctx.i18n.locale).toObject()), meta };
    }

    /** `GET /api/v1/account/reviews/awaiting` — delivered products still waiting for the shopper's review. */
    async awaiting(ctx: HttpContext) {
        const { customer } = await requireShopper(ctx);
        const lines = await OrderLineItem.query()
            .whereNotNull("product_id")
            .whereHas("order", (order) => {
                order.where("customer_id", Number(customer.id)).where("status", OrderStatus.Completed).whereNull("deleted_at");
            })
            .whereNotIn("product_id", (sub) => {
                sub.from("product_reviews").where("customer_id", Number(customer.id)).select("product_id");
            })
            .whereHas("product", (product) => {
                product.whereNull("deleted_at").where("reviews_allowed", true);
            })
            .preload("order")
            .preload("product", (product) =>
                product.preload("translations").preload("images", (images) => images.preload("media")),
            )
            .orderBy("id", "desc")
            .limit(AWAITING_LIMIT * 4);

        const seen = new Set<number>();
        const data = [];
        for (const line of lines) {
            const productId = Number(line.productId);
            if (seen.has(productId)) continue;
            seen.add(productId);
            data.push({
                product: productCard(line.product, ctx.i18n.locale)!,
                order_id: Number(line.orderId),
                order_number: Number(line.order.orderNumber),
                delivered_at: line.order.dateCompletedAt?.toISO() ?? null,
            });
            if (data.length >= AWAITING_LIMIT) break;
        }
        return { data };
    }

    async store(ctx: HttpContext) {
        const { user, customer } = await requireShopper(ctx);
        const payload = await ctx.request.validateUsing(accountReviewCreateValidator, {
            messagesProvider: ctx.i18n.createMessagesProvider(MESSAGES_PREFIX),
        });
        const product = await Product.query().where("id", payload.product_id).whereNull("deleted_at").first();
        if (!product) throw new AccountRuleException("E_NOT_FOUND", "Product not found", 404);
        if (!product.reviewsAllowed) {
            throw new AccountRuleException("E_REVIEWS_DISABLED", "Reviews are closed for this product", 403);
        }
        const existing = await ProductReview.query()
            .where("customer_id", Number(customer.id))
            .where("product_id", Number(product.id))
            .whereNotIn("status", ["trash"])
            .first();
        if (existing) {
            throw new AccountRuleException("E_REVIEW_DUPLICATE", "You have already reviewed this product", 409);
        }
        const bought = await OrderLineItem.query()
            .where("product_id", Number(product.id))
            .whereHas("order", (order) => order.where("customer_id", Number(customer.id)).where("status", OrderStatus.Completed))
            .first();

        const name = [customer.firstName, customer.lastName].filter(Boolean).join(" ").trim();
        const review = await ProductReview.create({
            productId: product.id,
            customerId: customer.id,
            reviewerName: name.length > 0 ? name : (user.phone ?? "—"),
            reviewerEmail: typeof user.email === "string" ? user.email : "",
            rating: payload.rating,
            title: payload.title ?? null,
            body: payload.body,
            pros: JSON.stringify(payload.pros ?? []),
            cons: JSON.stringify(payload.cons ?? []),
            recommended: payload.recommended ?? null,
            status: "pending",
            verified: bought !== null,
        });
        await notifyAdmins({
            type: "review.pending",
            titleKey: "notifications.review_pending.title",
            bodyKey: "notifications.review_pending.body",
            params: { reviewer: review.reviewerName, rating: review.rating },
            entityKind: "review",
            entityId: review.id,
        });
        const fresh = await withProductCard(ProductReview.query().where("id", Number(review.id))).firstOrFail();
        ctx.response.status(201);
        return { data: new AccountReviewTransformer(fresh, ctx.i18n.locale).toObject() };
    }

    async update(ctx: HttpContext) {
        const review = await this.loadEditable(ctx);
        const payload = await ctx.request.validateUsing(accountReviewUpdateValidator, {
            messagesProvider: ctx.i18n.createMessagesProvider(MESSAGES_PREFIX),
        });
        if (payload.rating !== undefined) review.rating = payload.rating;
        if (payload.title !== undefined) review.title = payload.title;
        if (payload.body !== undefined) review.body = payload.body;
        if (payload.pros !== undefined) review.pros = JSON.stringify(payload.pros);
        if (payload.cons !== undefined) review.cons = JSON.stringify(payload.cons);
        if (payload.recommended !== undefined) review.recommended = payload.recommended;
        await review.save();
        const fresh = await withProductCard(ProductReview.query().where("id", Number(review.id))).firstOrFail();
        return { data: new AccountReviewTransformer(fresh, ctx.i18n.locale).toObject() };
    }

    async destroy(ctx: HttpContext) {
        const review = await this.loadEditable(ctx);
        await review.delete();
        ctx.response.status(204);
    }

    /** The shopper's own review, still awaiting moderation (approved/rejected ones are frozen). */
    private async loadEditable(ctx: HttpContext): Promise<ProductReview> {
        const { customer } = await requireShopper(ctx);
        const id = numericParam(ctx.params.id, "Review not found");
        const review = await ProductReview.query().where("id", id).where("customer_id", Number(customer.id)).first();
        if (!review) throw new AccountRuleException("E_NOT_FOUND", "Review not found", 404);
        if (review.status !== "pending") {
            throw new AccountRuleException("E_REVIEW_NOT_EDITABLE", "Only pending reviews can be changed", 422);
        }
        return review;
    }
}
