import { SupportMacroSchema } from "#database/schema";

/**
 * A saved reply «پاسخ آماده»: shared when `owner_platform_user_id` is null, else personal; `actions` set status / priority / tags / team.
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportMacro extends SupportMacroSchema {
    static table = "support_macros";
    static connection = "postgres_admin";
}
