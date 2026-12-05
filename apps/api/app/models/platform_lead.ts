import { PlatformLeadSchema } from "#database/schema";

/** Lead statuses, in the order the console's status select lists them. */
export const LEAD_STATUSES = ["new", "contacted", "converted", "spam"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Where on the marketing page a lead came from (the clicked CTA). Anything else is stored as null. */
export const LEAD_SOURCE_REFS = ["hero", "header", "final", "start", "faq"] as const;

/**
 * A marketing lead from raayti.com's "leave your number" form (global control-plane data, no RLS).
 * Writes go through `LeadService` on the `postgres_admin` connection; the model exists so the
 * console list can ride the TableView primitive.
 */
export default class PlatformLead extends PlatformLeadSchema {
    static table = "platform_leads";
}
