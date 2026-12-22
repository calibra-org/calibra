import ace from "@adonisjs/core/services/ace";
import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import ProductVariationAttribute from "#models/product_variation_attribute";
import { createTaxableProduct, createVariation } from "#tests/helpers/cart";
import { createMember } from "#tests/helpers/members";
import { resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";
import { resetWithMockGateway } from "#tests/helpers/mock_psp";
import { eventTypes, resetSalesInvoices } from "#tests/helpers/sales_invoices";
import { TEST_TENANT_SLUG } from "#tests/helpers/tenant";

import { createAttributeWithTerm } from "../catalog/helpers.js";

/**
 * `sales-invoices:simulate`, the end-to-end smoke tool, against the suite's own server: off-grid catalog
 * prices, a variation, both discounts, VAT, shipping and an address typed through the public route.
 */
test.group("sales-invoices:simulate", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
        await resetWithMockGateway();
        await resetMessaging();
        await limiter.clear(["memory"]);
        return () => restoreMessagingDefaults();
    });

    for (const outcome of ["success", "cancel"]) {
        test(`${outcome}: the order matches the document`, async ({ assert }) => {
            await createMember({ email: "owner@invoices.test" });
            await createTaxableProduct({ regularPrice: 1_234_567 });
            const variable = await createTaxableProduct({ regularPrice: 1_000_000, type: "variable" });
            const variation = await createVariation(variable, 2_345_678);
            const { attribute, term } = await createAttributeWithTerm({
                code: `color_${Date.now()}`,
                attrFa: "رنگ",
                attrEn: "Color",
                term: { fa: "مشکی", en: "Black", slug: "black" },
            });
            await ProductVariationAttribute.create({ variationId: variation.id, attributeId: attribute.id, termId: term.id });

            const { HOST, PORT } = process.env;
            const command = await ace.exec("sales-invoices:simulate", [
                `--tenant=${TEST_TENANT_SLUG}`,
                `--api-url=http://${HOST}:${PORT}`,
                `--outcome=${outcome}`,
            ]);
            command.assertSucceeded();

            const invoice = await db.from("sales_invoices").firstOrFail();
            const order = await db.from("orders").where("id", invoice.order_id).firstOrFail();
            assert.equal(Number(order.grand_total), Number(invoice.grand_total));
            assert.isAbove(Number(invoice.tax_total), 0);
            assert.isAbove(Number(invoice.discount_total), 0);
            const paid = outcome === "success";
            assert.equal(invoice.status, paid ? "paid" : "open");
            assert.equal(order.status, paid ? "processing" : "failed");
            assert.deepEqual(await eventTypes(Number(invoice.id)), [
                "created",
                "sent",
                "viewed",
                "address_added",
                "pay_started",
                ...(paid ? ["paid", "converted"] : ["pay_failed"]),
            ]);
            const rows = await db.from("order_line_items").where("order_id", order.id).orderBy("id");
            assert.lengthOf(rows, 3);
        }).timeout(30_000);
    }
});
