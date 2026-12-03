import type { AdminSchemas } from "@raayti/sdk";

import { type AdapterContext, toAdminReview } from "#/lib/adapters/reviews";
import type { AdminReview, Paginated, ReviewStatus } from "#/lib/types";

type Schemas = AdminSchemas["schemas"];

/** One page of the admin reviews list as the API returns it. */
export interface ReviewListEnvelope {
    data: Schemas["AdminReview"][];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

/** Inputs {@link selectReviewsPage} reads from the hook's params. */
export interface SelectReviewsPageOptions {
    /** Fallback names for rows that come without their embedded product. */
    products?: AdapterContext["products"];
    tab: ReviewStatus | "any" | undefined;
    search: string | undefined;
    page: number;
    limit: number;
}

/** Adapt one wire page into view rows, applying the client-side tab rule and search. The rows keep the server's order. */
export function selectReviewsPage(payload: ReviewListEnvelope, opts: SelectReviewsPageOptions): Paginated<AdminReview> {
    const ctx: AdapterContext = { products: opts.products };
    const rowsAll = (payload.data ?? []).map((row) => toAdminReview(row, ctx));

    const tabFilter = (row: AdminReview): boolean => {
        /** Specific tabs are already narrowed server-side via `filter[]=status:eq:…`. Only
         *  the "All" view applies the WordPress rule that hides trashed rows. */
        if (opts.tab === undefined || opts.tab === "any") return row.status !== "trash";
        return true;
    };

    const term = opts.search?.trim().toLowerCase() ?? "";
    const searchFilter = (row: AdminReview): boolean => {
        if (term.length === 0) return true;
        /** TODO(api): server-side search across body/reviewer/email — currently a post-filter. */
        return (
            row.reviewerName.toLowerCase().includes(term) ||
            row.reviewerEmail.toLowerCase().includes(term) ||
            row.body.toLowerCase().includes(term) ||
            row.productName.fa.toLowerCase().includes(term) ||
            row.productName.en.toLowerCase().includes(term)
        );
    };

    const filtered = rowsAll.filter((row) => tabFilter(row) && searchFilter(row));
    const meta = payload.meta ?? { page: opts.page, limit: opts.limit, total: filtered.length, lastPage: 1 };
    return { data: filtered, meta };
}
