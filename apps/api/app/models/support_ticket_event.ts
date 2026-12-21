import { column } from "@adonisjs/lucid/orm";

import { SupportTicketEventSchema } from "#database/schema";

/**
 * One append-only timeline event of a ticket (status, priority, merge, SLA breach, …). `internal` events never reach the shop.
 *
 * Tenant-scoped (FORCE RLS); queries ride the request transaction.
 */
export default class SupportTicketEvent extends SupportTicketEventSchema {
    static table = "support_ticket_events";

    /** jsonb columns: stringified on write so a scalar or array value round-trips as JSON. */
    @column({ prepare: (value: unknown) => (value === null || value === undefined ? null : JSON.stringify(value)) })
    declare fromValue: unknown;

    @column({ prepare: (value: unknown) => (value === null || value === undefined ? null : JSON.stringify(value)) })
    declare toValue: unknown;

    @column({ prepare: (value: unknown) => JSON.stringify(value ?? {}) })
    declare payload: Record<string, unknown>;
}
