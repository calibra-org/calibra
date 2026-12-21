import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";
import { resetWithMockGateway } from "#tests/helpers/mock_psp";
import {
    dataOf,
    offer,
    payThrough,
    resetSalesInvoices,
    SALES_INVOICES,
    sendDocument,
    storedInvoice,
} from "#tests/helpers/sales_invoices";

/**
 * A paid document read as an ordinary order (`docs/invoices.md` §4.3): refunds return the VAT, the
 * print view's gap is the row discount, reports sum what was paid, and a recalculation changes nothing.
 */
test.group("A sales invoice order means what a checkout order means", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
        await resetWithMockGateway();
        await resetMessaging();
        await limiter.clear(["memory"]);
        return () => restoreMessagingDefaults();
    });

    for (const inclusive of [false, true]) {
        test(`${inclusive ? "inclusive" : "exclusive"} VAT`, async ({ client, assert }) => {
            const offered = await offer(client);
            const { owner, doc, productId } = offered;
            /** The offer helper sends an untaxed document; the taxed one is its own draft. */
            const draft = await client
                .post(`${SALES_INVOICES}`)
                .loginAs(owner)
                .json({
                    client_ref: crypto.randomUUID(),
                    kind: "invoice",
                    buyer: { phone: "09121234567" },
                    tax_enabled: true,
                    prices_include_tax: inclusive,
                    lines: [
                        {
                            kind: "product",
                            product_id: productId,
                            quantity_milli: 4000,
                            unit_price: 1_000_000,
                            tax_rate_bp: 1000,
                            discount: { kind: "fixed", value: 400_000 },
                        },
                    ],
                    discount: { kind: "fixed", value: 100_000 },
                });
            draft.assertStatus(201);
            const taxed = dataOf<typeof doc>(draft.body());
            const link = await sendDocument(client, owner, taxed.id);
            await payThrough(client, { ...offered, doc: taxed, ...link });

            const row = await storedInvoice(taxed.id);
            assert.equal(row.status, "paid");
            assert.isNull(row.proforma_number, "a direct invoice stays one");
            const order = await db.from("orders").where("id", row.order_id).firstOrFail();
            assert.isTrue(order.prices_include_tax);
            assert.equal(Number(order.grand_total), Number(row.grand_total));
            assert.equal(Number(order.tax_total), Number(row.tax_total));
            const line = await db.from("order_line_items").where("order_id", order.id).firstOrFail();
            const paidForRow = inclusive ? 3_600_000 : 3_600_000 + Math.round(Number(row.tax_total));
            assert.equal(Number(line.total_tax), 0);
            assert.equal(Number(line.total), paidForRow);
            const discount = inclusive ? 400_000 : 440_000;
            assert.isAtMost(Math.abs(Number(line.price_snapshot) * 4 - Number(line.total) - discount), 10_000);

            const recalculated = await client.post(`/api/v1/admin/orders/${order.id}/recalculate-totals`).loginAs(owner);
            recalculated.assertStatus(200);
            const after = await db.from("orders").where("id", order.id).firstOrFail();
            assert.equal(Number(after.grand_total), Number(row.grand_total));

            const top = await client.get("/api/v1/admin/reports/top-products").loginAs(owner);
            top.assertStatus(200);
            assert.include(top.text(), String(paidForRow));

            const unit = Math.round(Number(line.total) / 4);
            const refund = await client
                .post(`/api/v1/admin/orders/${order.id}/refunds`)
                .header("Idempotency-Key", `si-refund-${inclusive}`)
                .loginAs(owner)
                .json({ line_items: [{ order_line_item_id: Number(line.id), quantity: 1, refund_amount_minor: unit }] });
            refund.assertStatus(201);
            const stored = await db.from("order_refunds").where("order_id", order.id).firstOrFail();
            assert.equal(Number(stored.amount_minor), unit, "one unit back, its VAT included");
        });
    }
});
