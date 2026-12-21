import { SupportSavedViewSchema } from "#database/schema";

/**
 * A console inbox view: shared when `owner_platform_user_id` is null, else personal; `filters` are the list's query.
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportSavedView extends SupportSavedViewSchema {
    static table = "support_saved_views";
    static connection = "postgres_admin";
}
