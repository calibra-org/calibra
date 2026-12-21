import { column, hasMany } from "@adonisjs/lucid/orm";
import type { HasMany } from "@adonisjs/lucid/types/relations";

import { SupportTicketSchema } from "#database/schema";
import SupportTicketAttachment from "#models/support_ticket_attachment";
import SupportTicketEvent from "#models/support_ticket_event";
import SupportTicketMessage from "#models/support_ticket_message";
import SupportTicketParticipant from "#models/support_ticket_participant";
import type { TicketChannel, TicketImpact, TicketPriority, TicketStatus } from "#services/support/ticket_rules";

/**
 * A support ticket a shop member sent Raayti (`docs/support.md` §4). Tenant-scoped (FORCE RLS);
 * the console reads it over `postgres_admin` with an explicit `tenant_id` filter. `number` comes from
 * the GLOBAL `support_ticket_number_seq`, so `#1234` is unique across shops. Status moves only
 * through `#services/support/ticket_rules#transition`; `version` bumps on every field change (the
 * console's PATCH guard).
 */
export default class SupportTicket extends SupportTicketSchema {
    static table = "support_tickets";

    declare status: TicketStatus;
    declare priority: TicketPriority;
    declare impact: TicketImpact | null;
    declare channel: TicketChannel;
    declare tags: string[];

    /** jsonb: stringified on write (node-pg would send a JS array as a Postgres array literal). */
    @column({ prepare: (value: unknown) => JSON.stringify(value ?? []) })
    declare linkedRefs: Array<{ kind: string; id: number }>;

    @column({ prepare: (value: unknown) => JSON.stringify(value ?? {}) })
    declare context: Record<string, unknown>;

    @column({ prepare: (value: unknown) => JSON.stringify(value ?? {}) })
    declare fields: Record<string, string>;

    @hasMany(() => SupportTicketMessage, { foreignKey: "ticketId" })
    declare messages: HasMany<typeof SupportTicketMessage>;

    @hasMany(() => SupportTicketAttachment, { foreignKey: "ticketId" })
    declare attachments: HasMany<typeof SupportTicketAttachment>;

    @hasMany(() => SupportTicketEvent, { foreignKey: "ticketId" })
    declare events: HasMany<typeof SupportTicketEvent>;

    @hasMany(() => SupportTicketParticipant, { foreignKey: "ticketId" })
    declare participants: HasMany<typeof SupportTicketParticipant>;
}
