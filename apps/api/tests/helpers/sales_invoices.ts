import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import PaymentGateway from "#models/payment_gateway";
import type User from "#models/user";
import { createTaxableProduct, resetWithFoundation } from "#tests/helpers/cart";
import { createMember } from "#tests/helpers/members";
import { clickOutcome, followCallback } from "#tests/helpers/mock_psp";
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

/** Sends a draft through the API without an SMS; answers the link's token. */
export async function sendDocument(client: ApiClient, member: User, id: number): Promise<{ token: string; url: string }> {
    const res = await client.post(`${SALES_INVOICES}/${id}/send`).loginAs(member).json({ sms: false });
    res.assertStatus(200);
    const { url } = (res.body() as { link: { url: string } }).link;
    return { url, token: url.split("/i/")[1]! };
}

/** The public routes of one link. */
export const publicPath = (token: string, action = "") =>
    `/api/v1/storefront/sales-invoices/${token}${action === "" ? "" : `/${action}`}`;

/** The document's row as stored. */
export async function storedInvoice(id: number): Promise<Record<string, any>> {
    return db.from("sales_invoices").where("id", id).firstOrFail();
}

/** The document's history, oldest first. */
export async function eventTypes(id: number): Promise<string[]> {
    const rows = await db.from("sales_invoice_events").where("invoice_id", id).orderBy("id", "asc").select("type");
    return rows.map((row) => String(row.type));
}

/** A click on the pay button. `key` stands for one page's button. */
export async function pay(client: ApiClient, token: string, gatewayId: number, opts: { version?: number; key?: string } = {}) {
    const request = client.post(publicPath(token, "pay"));
    if (opts.key) request.header("Idempotency-Key", opts.key);
    return request.json({ payment_gateway_id: gatewayId, expected_version: opts.version ?? 1 });
}

/** A document the customer can pay, and what a spec needs to follow it. */
export interface Offer {
    owner: User;
    gateway: PaymentGateway;
    productId: number;
    doc: InvoiceBody;
    token: string;
    url: string;
}

/** Units of a simple product on the shelf. */
export async function stockOf(productId: number): Promise<number> {
    const row = await db.from("inventory_items").where("product_id", productId).whereNull("variation_id").firstOrFail();
    return Number(row.stock_quantity);
}

/** A sent proforma: two of a product, and one custom row. */
export async function offer(client: ApiClient, body: Record<string, unknown> = {}): Promise<Offer> {
    const owner = await createMember({ email: "owner@invoices.test" });
    const product = await createTaxableProduct({ regularPrice: 1_000_000 });
    const doc = await createDraft(client, owner, {
        buyer: { phone: "09121234567", first_name: "علی", last_name: "رضایی" },
        lines: [
            { kind: "product", product_id: Number(product.id), quantity_milli: 2000 },
            { kind: "custom", name: "نصب", unit: "ساعت", quantity_milli: 1500, unit_price: 200_000 },
        ],
        ...body,
    });
    const gateway = await PaymentGateway.findByOrFail("code", "mock");
    return { owner, gateway, productId: Number(product.id), doc, ...(await sendDocument(client, owner, doc.id)) };
}

/** The PSP page a pay click answered with. */
export function redirectOf(body: unknown): string {
    const result = dataOf<{ outcome: string; redirect_url: string }>(body);
    if (result.outcome !== "redirect") throw new Error(`expected a redirect, got ${JSON.stringify(result)}`);
    return result.redirect_url;
}

/** Pays an offer through the mock PSP; answers where the customer lands. */
export async function payThrough(client: ApiClient, offered: Offer, outcome = "success"): Promise<string> {
    const redirect = redirectOf((await pay(client, offered.token, Number(offered.gateway.id))).body());
    const click = await clickOutcome(client, redirect, outcome);
    return followCallback(client, click.location!);
}
