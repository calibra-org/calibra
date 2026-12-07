import type { AdminSchemas } from "@raayti/sdk";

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

/** A product summary from the API (`AdminReviewProduct` / `AdminProductSummary`) → the lookup entry the columns read. */
export function productLookupEntry(product: {
    translations: { locale: string; name: string; slug: string }[];
    image_url?: string | null;
    featured_image_url?: string | null;
}): ProductLookupEntry {
    const fa = product.translations.find((t) => t.locale === "fa") ?? product.translations[0];
    const en = product.translations.find((t) => t.locale === "en") ?? fa;
    return {
        name: { fa: fa?.name ?? "", en: en?.name ?? fa?.name ?? "" },
        slug: { fa: fa?.slug ?? "", en: en?.slug ?? fa?.slug ?? "" },
        image: product.image_url ?? product.featured_image_url ?? null,
    };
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
    /** The list embeds each review's product; single-row responses fall back to the lookup. */
    const product = (r.product ? productLookupEntry(r.product) : undefined) ?? ctx.products?.get(r.product_id);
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
        replyDraft: r.reply?.draft === true,
        title: r.title ?? null,
        pros: r.pros ?? [],
        cons: r.cons ?? [],
        recommended: r.recommended ?? null,
        likesCount: r.likes_count ?? 0,
        dislikesCount: r.dislikes_count ?? 0,
    };
}
