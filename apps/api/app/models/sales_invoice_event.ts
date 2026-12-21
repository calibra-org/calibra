import { column } from "@adonisjs/lucid/orm";

import { SalesInvoiceEventSchema } from "#database/schema";
import type { SalesInvoiceActorKind, SalesInvoiceEventType } from "#services/sales_invoices/invoice_rules";

/**
 * One history event of a sales invoice (`docs/invoices.md` §2.1, §2.4): `sent` and `updated` carry the
 * full version snapshot, `pay_*` the attempt and reason. Never the link token, never a full phone.
 * `actor_user_id` is a membership id with no foreign key (names through `ActorDirectory`).
 */
export default class SalesInvoiceEvent extends SalesInvoiceEventSchema {
    static table = "sales_invoice_events";

    declare type: SalesInvoiceEventType;
    declare actorKind: SalesInvoiceActorKind;

    @column({ prepare: (value: unknown) => JSON.stringify(value ?? {}) })
    declare payload: Record<string, unknown>;
}
