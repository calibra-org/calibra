import { SupportSlaPolicySchema } from "#database/schema";

/**
 * One SLA target row: plan tier × priority, minutes of `clock` (`business` or `calendar`). See `#services/support/sla_policy`.
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportSlaPolicy extends SupportSlaPolicySchema {
    static table = "support_sla_policies";
    static connection = "postgres_admin";
}
