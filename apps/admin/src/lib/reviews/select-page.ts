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
    sortSpec: string | undefined;
    page: number;
    limit: number;
}

/** Adapt one wire page into view rows, applying the client-side tab rule, search and sort. */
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
    const sorted = sortReviews(filtered, opts.sortSpec);
    const meta = payload.meta ?? { page: opts.page, limit: opts.limit, total: filtered.length, lastPage: 1 };
    return { data: sorted, meta };
}

function sortReviews(rows: AdminReview[], spec: string | undefined): AdminReview[] {
    if (spec === undefined || spec === "") return rows;
    const direction = spec.startsWith("-") ? "desc" : "asc";
    const id = spec.startsWith("-") ? spec.slice(1) : spec;
    const copy = [...rows];
    copy.sort((a, b) => {
        const av = sortValue(a, id);
        const bv = sortValue(b, id);
        if (av < bv) return direction === "asc" ? -1 : 1;
        if (av > bv) return direction === "asc" ? 1 : -1;
        return 0;
    });
    return copy;
}

function sortValue(row: AdminReview, id: string): number | string {
    switch (id) {
        case "rating":
            return row.rating;
        case "reviewer":
            return row.reviewerName.toLowerCase();
        case "product":
            return row.productName.fa.toLowerCase();
        case "date":
            return row.createdAt;
        default:
            return row.id;
    }
}
