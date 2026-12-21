import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import type User from "#models/user";
import { resetWithFoundation } from "#tests/helpers/cart";
import { truncatePhase05Tables } from "#tests/helpers/orders";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/** Shared setup of the sales-invoice API specs (`tests/functional/sales_invoices/*`). */

export const SALES_INVOICES = "/api/v1/admin/sales-invoices";

export interface InvoiceBody {
    id: number;
    kind: string;
    status: string;
    state: string;
    version: number;
    proforma_number: number | null;
    invoice_number: number | null;
    customer_id: number | null;
    customer_created_here: boolean;
    created_via: string;
    buyer: Record<string, string | null>;
    grand_total: number;
    totals: Record<string, number>;
    lines: Array<Record<string, unknown> & { id: number; name: string; unit_price: number; catalog_price: number | null }>;
    warnings: Array<{ code: string; line?: number }>;
    notes_internal: string | null;
    validity_hours: number;
    created_by: { id: number; name: string | null } | null;
}

export const dataOf = <T>(body: unknown) => (body as { data: T }).data;
export const errorOf = (body: unknown) => (body as { errors: Array<Record<string, unknown>> }).errors[0]!;

/** Empties every table the specs write (customers cascade to documents) and the two counters. */
export async function resetSalesInvoices(): Promise<void> {
    await resetWithFoundation();
    await truncatePhase05Tables();
    await db.rawQuery(`TRUNCATE TABLE "sales_invoices" RESTART IDENTITY CASCADE`);
    await db.from("tenant_number_counters").whereIn("kind", ["proforma", "sales_invoice"]).delete();
    await db.from("settings").where("tenant_id", TEST_TENANT_ID).where("group_key", "sales_invoices").delete();
    await cache.clear();
}

/** A draft through the API, tax off so totals are plain sums. */
export async function createDraft(client: ApiClient, member: User, body: Record<string, unknown> = {}): Promise<InvoiceBody> {
    const res = await client
        .post(SALES_INVOICES)
        .loginAs(member)
        .json({
            client_ref: randomUUID(),
            kind: "proforma",
            tax_enabled: false,
            lines: [{ kind: "custom", name: "خدمات نصب", quantity_milli: 1000, unit_price: 2_500_000 }],
            ...body,
        });
    res.assertStatus(201);
    return dataOf<InvoiceBody>(res.body());
}

/**
 * Moves a draft to `open` the way a send would leave it (the send route ships later): a link hash,
 * the window and the expiry, plus the `sent` event of version 1.
 */
export async function markOpen(id: number, opts: { expiresInHours?: number } = {}): Promise<void> {
    const now = DateTime.utc();
    await db.rawQuery(
        `UPDATE sales_invoices SET status = 'open', token_hash = decode(md5(random()::text) || md5(random()::text), 'hex'),
            sent_at = ?, last_sent_at = ?, window_started_at = ?, expires_at = ? WHERE id = ?`,
        [now.toSQL(), now.toSQL(), now.toSQL(), now.plus({ hours: opts.expiresInHours ?? 48 }).toSQL(), id],
    );
}
