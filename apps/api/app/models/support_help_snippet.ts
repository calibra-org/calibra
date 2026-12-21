import { SupportHelpSnippetSchema } from "#database/schema";

/**
 * A short curated answer shown beside the new-ticket form (deflection) until a help centre exists.
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportHelpSnippet extends SupportHelpSnippetSchema {
    static table = "support_help_snippets";
    static connection = "postgres_admin";
}
