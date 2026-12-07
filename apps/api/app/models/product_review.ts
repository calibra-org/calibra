import { afterDelete, afterSave, beforeSave, belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { ProductReviewSchema } from "#database/schema";
import Product from "#models/product";
import { CacheInvalidation } from "#services/cache_invalidation";
import { maybeTenantId } from "#services/tenant_context";

/** Columns a shopper sees on the review list (likes / dislikes counters excluded: they churn per vote). */
const PUBLIC_COLUMNS = [
    "status",
    "rating",
    "title",
    "body",
    "pros",
    "cons",
    "recommended",
    "replyBody",
    "repliedAt",
    "replyDraft",
    "productId",
];

export default class ProductReview extends ProductReviewSchema {
    static table = "product_reviews";

    @belongsTo(() => Product, { foreignKey: "productId" })
    declare product: BelongsTo<typeof Product>;

    /**
     * What a pending save changes for the storefront: `list` (the product's public review list) and
     * `aggregate` (the approved set behind the rating, review count and `popularity` sort).
     */
    declare $reviewChange?: { list: boolean; aggregate: boolean };

    @beforeSave()
    static captureReviewChange(review: ProductReview) {
        const dirty = Object.keys(review.$dirty);
        const isNew = !review.$isPersisted;
        const approved = review.status === "approved" || review.$original.status === "approved";
        review.$reviewChange = {
            list: isNew || dirty.some((key) => PUBLIC_COLUMNS.includes(key)),
            aggregate: approved && (isNew || dirty.includes("status") || dirty.includes("rating") || dirty.includes("productId")),
        };
    }

    /** Busts the product's cached payloads after the write commits (review moderation, replies, edits). */
    @afterSave()
    static async invalidateAfterSave(review: ProductReview) {
        const change = review.$reviewChange;
        review.$reviewChange = undefined;
        if (!change?.list) return;
        const tenantId = review.tenantId ?? maybeTenantId();
        if (tenantId === null || tenantId === undefined) return;
        await CacheInvalidation.reviewsChanged(tenantId, review.productId, change.aggregate, review.$trx);
    }

    @afterDelete()
    static async invalidateAfterDelete(review: ProductReview) {
        const tenantId = review.tenantId ?? maybeTenantId();
        if (tenantId === null || tenantId === undefined) return;
        await CacheInvalidation.reviewsChanged(tenantId, review.productId, review.status === "approved", review.$trx);
    }
}
