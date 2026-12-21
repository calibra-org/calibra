import { SupportIncidentSubscriptionSchema } from "#database/schema";

/**
 * A member following an incident («پیگیری این اختلال») without a ticket.
 *
 * Tenant-scoped (FORCE RLS); queries ride the request transaction.
 */
export default class SupportIncidentSubscription extends SupportIncidentSubscriptionSchema {
    static table = "support_incident_subscriptions";
}
