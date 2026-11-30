import type { AdminSchemas } from "@calibra/sdk";

import type { AdminReview, LocalizedString, ReviewStatus } from "#/lib/types";

type Schemas = AdminSchemas["schemas"];
type SdkAdminReview = Schemas["AdminReview"];

function dup(value: string | null | undefined): LocalizedString {
    const safe = typeof value === "string" ? value : "";
    return { fa: safe, en: safe };
}

function clampRating(n: number): 1 | 2 | 3 | 4 | 5 {
    return Math.min(5, Math.max(1, Math.round(n))) as 1 | 2 | 3 | 4 | 5;
}

export interface ProductLookupEntry {
    name: LocalizedString;
    slug: LocalizedString;
    image?: string | null;
}

export interface AdapterContext {
    /** Joined product info keyed by product id. Missing entries fall back to `#{id}`. */
    products?: Map<number, ProductLookupEntry>;
}

/**
 * SDK `AdminReview` → admin view `AdminReview`. Status maps 1:1 — the API and the view share the
 * same four moderation states (`pending` / `approved` / `spam` / `trash`).
 */
export function toAdminReview(r: SdkAdminReview, ctx: AdapterContext = {}): AdminReview {
    const status: ReviewStatus = r.status;
    const product = ctx.products?.get(r.product_id);
    return {
        id: r.id,
        productId: r.product_id,
        productName: product?.name ?? dup(""),
        productSlug: product?.slug ?? dup(""),
        productImage: product?.image ?? null,
        customerId: r.customer_id ?? null,
        reviewerName: r.reviewer_name,
        reviewerEmail: r.reviewer_email ?? "",
        rating: clampRating(r.rating),
        body: r.body,
        status,
        verified: Boolean(r.verified),
        createdAt: r.created_at ?? new Date().toISOString(),
        updatedAt: r.updated_at ?? null,
        reply: r.reply?.body ?? null,
        repliedAt: r.reply?.replied_at ?? null,
        title: r.title ?? null,
        pros: r.pros ?? [],
        cons: r.cons ?? [],
        recommended: r.recommended ?? null,
        likesCount: r.likes_count ?? 0,
        dislikesCount: r.dislikes_count ?? 0,
    };
}
