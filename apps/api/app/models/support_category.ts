import { SupportCategorySchema } from "#database/schema";

/**
 * A support topic «موضوع» (drag-ordered): fa/en name, inference keywords and route prefixes, at most three topic fields, default team and priority.
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportCategory extends SupportCategorySchema {
    static table = "support_categories";
    static connection = "postgres_admin";
}
