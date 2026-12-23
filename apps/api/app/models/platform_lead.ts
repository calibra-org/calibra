import { PlatformLeadSchema } from "#database/schema";

/** Lead statuses, in the order the console's status select lists them. */
export const LEAD_STATUSES = ["new", "contacted", "converted", "spam"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

/**
 * A number somebody left on raayti.com before it had signup (global control-plane data, no RLS). Read-only
 * history apart from the console's status and note (`LeadService`), on the `postgres_admin` connection.
 */
export default class PlatformLead extends PlatformLeadSchema {
    static table = "platform_leads";
}
