import { hasMany } from "@adonisjs/lucid/orm";
import type { HasMany } from "@adonisjs/lucid/types/relations";

import { SupportTicketMessageSchema } from "#database/schema";
import SupportTicketAttachment from "#models/support_ticket_attachment";
import type { MessageVisibility, SupportActorKind } from "#services/support/ticket_rules";

/**
 * One message on a ticket. `body` is the light-markdown source (`@raayti/shared/light-markdown`),
 * `body_text` its plain text for search and previews. `internal` notes are operator-only (a CHECK
 * refuses any other author) and never leave the console's API.
 */
export default class SupportTicketMessage extends SupportTicketMessageSchema {
    static table = "support_ticket_messages";

    declare authorKind: SupportActorKind;
    declare visibility: MessageVisibility;
    declare mentions: Array<number | string>;

    @hasMany(() => SupportTicketAttachment, { foreignKey: "messageId" })
    declare attachments: HasMany<typeof SupportTicketAttachment>;
}
