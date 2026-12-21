import { SupportTicketParticipantSchema } from "#database/schema";

/**
 * A shop member on a ticket (`requester` or `cc`) with their read position, which drives unread dots and «دیده شد» receipts.
 *
 * Tenant-scoped (FORCE RLS); queries ride the request transaction.
 */
export default class SupportTicketParticipant extends SupportTicketParticipantSchema {
    static table = "support_ticket_participants";
}
