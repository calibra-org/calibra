import type ProductReview from "#models/product_review";
import type { ProductSummary } from "#services/catalog/product_summaries";

/** Columns of the reviews CSV, in order. The header row is `messages.reviews_export.columns.*`. */
export const REVIEW_CSV_COLUMNS = [
    "product",
    "rating",
    "status",
    "reviewer",
    "email",
    "verified",
    "recommended",
    "title",
    "body",
    "pros",
    "cons",
    "likes",
    "dislikes",
    "reply",
    "date",
    "created_at",
    "replied_at",
] as const;

export type ReviewCsvColumn = (typeof REVIEW_CSV_COLUMNS)[number];

export interface ReviewCsvLabels {
    locale: string;
    status(status: string): string;
    yes: string;
    no: string;
}

function list(value: unknown): string {
    return Array.isArray(value) ? value.filter((item) => typeof item === "string" && item !== "").join("\n") : "";
}

function productName(product: ProductSummary | undefined, locale: string): string {
    const names = product?.translations ?? [];
    return (
        names.find((row) => row.locale === locale && row.name !== "")?.name ?? names.find((row) => row.name !== "")?.name ?? ""
    );
}

/**
 * One CSV row per review. `date` is the shop-readable day (Jalali for Persian, Tehran time);
 * `created_at` / `replied_at` stay ISO-8601 UTC so a spreadsheet sorts them. A reply that is still a
 * draft is left out: shoppers cannot see it either.
 */
export function reviewToCsvRow(
    review: ProductReview,
    product: ProductSummary | undefined,
    labels: ReviewCsvLabels,
): Record<ReviewCsvColumn, string | number> {
    const yesNo = (value: boolean) => (value ? labels.yes : labels.no);
    const published = review.replyDraft ? null : review.replyBody;
    return {
        product: productName(product, labels.locale),
        rating: review.rating,
        status: labels.status(review.status),
        reviewer: review.reviewerName ?? "",
        email: review.reviewerEmail ?? "",
        verified: yesNo(review.verified),
        recommended: review.recommended === null ? "" : yesNo(review.recommended),
        title: review.title ?? "",
        body: review.body ?? "",
        pros: list(review.pros),
        cons: list(review.cons),
        likes: review.likesCount,
        dislikes: review.dislikesCount,
        reply: published ?? "",
        date: new Intl.DateTimeFormat(labels.locale === "fa" ? "fa-IR-u-ca-persian-nu-latn" : "en-GB", {
            timeZone: "Asia/Tehran",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).format(review.createdAt.toJSDate()),
        created_at: review.createdAt.toUTC().toISO() ?? "",
        replied_at: published === null ? "" : (review.repliedAt?.toUTC().toISO() ?? ""),
    };
}
