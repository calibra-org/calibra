import { SupportTicketAttachmentSchema } from "#database/schema";

/**
 * A file on a ticket, in the PRIVATE support bucket (`#services/support/attachment_storage`).
 * `message_id` is null while the upload is pending (sent within a day or pruned); `ticket_id` is
 * null too for uploads made before the ticket exists. Served only by streaming through the
 * authenticated admin / console routes.
 */
export default class SupportTicketAttachment extends SupportTicketAttachmentSchema {
    static table = "support_ticket_attachments";
}
