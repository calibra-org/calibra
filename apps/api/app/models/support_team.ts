import { SupportTeamSchema } from "#database/schema";

/**
 * A support team (Billing, Technical, …): tickets route to one by topic (`support_categories.default_team`).
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportTeam extends SupportTeamSchema {
    static table = "support_teams";
    static connection = "postgres_admin";
}
