import { SupportTeamMemberSchema } from "#database/schema";

/**
 * An operator's membership of a support team (`is_lead` gets «ناراضی» CSAT and escalation alerts).
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportTeamMember extends SupportTeamMemberSchema {
    static table = "support_team_members";
    static connection = "postgres_admin";
}
