import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";
import vine from "@vinejs/vine";

import ProductReview from "#models/product_review";
import { type AdminReviewsViewQuery, adminReviewsView } from "#table_views/admin/reviews";

/** The reviews list's query: the TableView grammar plus `q`. Any other key is a 422. */
export const adminReviewsListValidator = adminReviewsView.compileStrict({
    extras: { q: vine.string().trim().minLength(1).maxLength(120).optional() },
});

export type AdminReviewsQuery = AdminReviewsViewQuery & { q?: string };

/** `LIKE` wildcards in what the operator typed are ordinary characters. */
function likeNeedle(q: string): string {
    return `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/** Arabic yeh / kaf read as the Persian ones on both sides, so a phone keyboard's spelling still matches. */
const fold = (expression: string) => `translate(${expression}, 'يىك', 'ییک')`;

const SEARCHED = [
    "product_reviews.reviewer_name",
    "product_reviews.reviewer_email",
    "coalesce(product_reviews.title, '')",
    "product_reviews.body",
];

/**
 * The reviews an admin query starts from: every review, narrowed by `q` (reviewer, email, title,
 * text, or the product's name in any language). The list, the tab counts and the CSV export share it,
 * so the file holds exactly what the screen counted.
 */
export function searchedReviews(q: string | undefined): ModelQueryBuilderContract<typeof ProductReview> {
    const query = ProductReview.query();
    if (q === undefined) return query;
    const needle = likeNeedle(q);
    return query.where((sub) => {
        for (const column of SEARCHED) sub.orWhereRaw(`${fold(column)} ILIKE ${fold("?")}`, [needle]);
        sub.orWhereRaw(
            `EXISTS (SELECT 1 FROM product_translations pt WHERE pt.product_id = product_reviews.product_id AND ${fold("pt.name")} ILIKE ${fold("?")})`,
            [needle],
        );
    });
}
