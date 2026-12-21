import { SupportTicketEventSchema } from "#database/schema";

/**
 * One append-only timeline event of a ticket (status, priority, merge, SLA breach, …). `internal` events never reach the shop.
 *
 * Tenant-scoped (FORCE RLS); queries ride the request transaction.
 */
export default class SupportTicketEvent extends SupportTicketEventSchema {
    static table = "support_ticket_events";
}
