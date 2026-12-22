import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import type { ApiResponse } from "@japa/api-client";
import { test } from "@japa/runner";

import Order from "#models/order";
import { PdfRenderError } from "#services/pdf/gotenberg_client";
import { setPdfRenderer } from "#services/pdf/renderer";
import { salesInvoicePdfDashboardLimit } from "#services/sales_invoices/pdf_limits";
import { appRoleBearer, switchToAppRoleConnection } from "#tests/helpers/app_role";
import { createTaxableProduct } from "#tests/helpers/cart";
import { createMember } from "#tests/helpers/members";
import { resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";
import { checkoutWithMock, resetWithMockGateway } from "#tests/helpers/mock_psp";
import { makeDraftOrder } from "#tests/helpers/orders";
import { dropOtherTenant, ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/other_tenant";
import { FakeRenderer } from "#tests/helpers/pdf";
import { errorOf, offer, payThrough, resetSalesInvoices } from "#tests/helpers/sales_invoices";
import { createShopper } from "#tests/helpers/shopper";

/** Orders as PDFs (`docs/invoices.md` §8.8): the invoice, the packing slip, several in one file, and who may ask. */

const FONTS = ["Vazirmatn-Regular.ttf", "Vazirmatn-Bold.ttf"];
const path = (ids: string | number | bigint, document: string, extra = "") =>
    `/api/v1/admin/orders/pdf?ids=${ids}&document=${document}${extra}`;
const bytes = (res: ApiResponse) => Buffer.from(res.body() as Uint8Array).toString("utf8");

async function codOrder(client: Parameters<typeof checkoutWithMock>[0], quantity = 2): Promise<Order> {
    const product = await createTaxableProduct({ regularPrice: 1_000_000 });
    const submit = await checkoutWithMock(client, product, { gatewayCode: "cod", quantity });
    return Order.findByOrFail("order_key", submit.body.data.order_key);
}

test.group("Order PDF", (group) => {
    let renderer: FakeRenderer;

    group.each.setup(async () => {
        await resetSalesInvoices();
        await resetWithMockGateway();
        await resetMessaging();
        await limiter.clear(["memory"]);
        renderer = new FakeRenderer();
        setPdfRenderer(renderer);
        return () => {
            setPdfRenderer(null);
            return restoreMessagingDefaults();
        };
    });

    test("only a member of the shop prints", async ({ client, assert }) => {
        const order = await codOrder(client);
        (await client.get(path(order.id, "invoice"))).assertStatus(401);
        const { user: shopper } = await createShopper();
        (await client.get(path(order.id, "invoice")).loginAs(shopper)).assertStatus(401);
        assert.lengthOf(renderer.documents, 0);
    });

    test("staff print an order's invoice in either layout, with its cash due", async ({ client, assert }) => {
        const staff = await createMember({ email: "staff@orders.test", role: "staff" });
        const order = await codOrder(client);
        const res = await client.get(path(order.id, "invoice", "&template=modern")).loginAs(staff);
        res.assertStatus(200);
        assert.equal(bytes(res), "%PDF-1.7 fake");
        assert.equal(res.header("content-type"), "application/pdf");
        assert.equal(res.header("content-disposition"), `inline; filename="order-${order.orderNumber}-invoice.pdf"`);
        assert.equal(res.header("cache-control"), "private, no-store");
        assert.deepEqual(renderer.files, FONTS);
        assert.include(renderer.html, "--accent:");
        assert.include(renderer.html, "پرداخت در محل:");
        assert.include(renderer.html, "هنگام تحویل از مشتری دریافت می‌شود");

        (await client.get(path(order.id, "invoice", "&template=official")).loginAs(staff)).assertStatus(200);
        assert.include(renderer.html, "A4 landscape");
        assert.include(renderer.html, "شمارهٔ سفارش");
    });

    test("without a layout the shop's default prints", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@orders.test" });
        const order = await codOrder(client);
        (
            await client.patch("/api/v1/admin/settings/sales-invoices").loginAs(owner).json({ pdf_template: "official" })
        ).assertStatus(200);
        (await client.get(path(order.id, "invoice")).loginAs(owner)).assertStatus(200);
        assert.include(renderer.html, "A4 landscape");
    });

    test("the packing slip carries the note and the barcode, and no price but the cash due", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@orders.test" });
        const order = await codOrder(client);
        await order.merge({ customerNote: "زنگ <b>نزنید</b>", itemsTotal: 77_777_770 }).save();
        const res = await client.get(path(order.id, "packing_slip")).loginAs(owner);
        res.assertStatus(200);
        assert.equal(res.header("content-disposition"), `inline; filename="order-${order.orderNumber}-packing-slip.pdf"`);
        assert.include(renderer.html, "برگهٔ بسته‌بندی");
        assert.include(renderer.html, "زنگ &lt;b&gt;نزنید&lt;/b&gt;");
        assert.include(renderer.html, `class="barcode"`);
        assert.include(renderer.html, "دریافت در محل");
        assert.notInclude(renderer.html, "۷٬۷۷۷٬۷۷۷");
    });

    test("an order paid through a sales invoice prints that document", async ({ client, assert }) => {
        const offered = await offer(client);
        await payThrough(client, offered);
        const order = await Order.query().where("created_via", "sales_invoice").firstOrFail();
        (await client.get(path(order.id, "invoice")).loginAs(offered.owner)).assertStatus(200);
        assert.include(renderer.html, "فاکتور فروش");
        assert.include(renderer.html, "اعتبارسنجی فاکتور");
        assert.include(renderer.files, "qr.svg");
        (await client.get(path(order.id, "packing_slip")).loginAs(offered.owner)).assertStatus(200);
        assert.include(renderer.html, "برگهٔ بسته‌بندی");
    });

    test("several orders are one file, each once, in the order asked for", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@orders.test" });
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const make = () => makeDraftOrder({ productId: Number(product.id), quantity: 1, price: 1_000_000 });
        const [first, second] = [await make(), await make()];
        const res = await client.get(path(`${second.id},${first.id},${second.id}`, "packing_slip")).loginAs(owner);
        res.assertStatus(200);
        assert.equal(bytes(res), "%PDF-1.7 merged");
        assert.equal(res.header("content-disposition"), `inline; filename="orders-packing-slips.pdf"`);
        assert.deepEqual(renderer.merges, [2]);
        assert.lengthOf(renderer.documents, 2);
        (await client.get(path(`${first.id}%2C${second.id}`, "packing_slip")).loginAs(owner)).assertStatus(200);
        assert.deepEqual(renderer.merges, [2, 2]);
    });

    test("a missing, trashed or foreign order is 404 and nothing prints", async ({ client, assert, cleanup }) => {
        const owner = await createMember({ email: "owner@orders.test" });
        const order = await codOrder(client);
        (await client.get(path(`${order.id},999999`, "invoice")).loginAs(owner)).assertStatus(404);

        await ensureOtherTenant();
        cleanup(() => dropOtherTenant());
        const foreign = await codOrder(client);
        await db.from("orders").where("id", Number(foreign.id)).update({ tenant_id: OTHER_TENANT_ID });
        const bearer = await appRoleBearer(owner);
        const restore = await switchToAppRoleConnection();
        try {
            (await client.get(path(foreign.id, "invoice")).bearerToken(bearer)).assertStatus(404);
        } finally {
            await restore();
        }

        await db.from("orders").where("id", Number(order.id)).update({ deleted_at: new Date() });
        (await client.get(path(order.id, "invoice")).loginAs(owner)).assertStatus(404);
        assert.lengthOf(renderer.documents, 0);
    });

    test("a malformed request is 422", async ({ client }) => {
        const owner = await createMember({ email: "owner@orders.test" });
        const many = Array.from({ length: 31 }, (_, index) => index + 1).join(",");
        const bad = [path("", "invoice"), path("abc", "invoice"), path(many, "invoice"), path(1, "receipt")];
        for (const url of [...bad, path(1, "invoice", "&template=fancy")]) {
            (await client.get(url).loginAs(owner)).assertStatus(422);
        }
    });

    test("an outage is 503 with a message", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@orders.test" });
        const order = await codOrder(client);
        renderer.failure = new PdfRenderError("timeout", "slow");
        const failed = await client.get(path(order.id, "invoice")).loginAs(owner);
        failed.assertStatus(503);
        assert.equal(errorOf(failed.body()).code, "E_PDF_UNAVAILABLE");
        renderer.up = false;
        (await client.get(path(order.id, "invoice")).loginAs(owner)).assertStatus(503);
        assert.lengthOf(renderer.documents, 1);
    });

    test("every order of a file counts against the shop's hourly budget", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@orders.test" });
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const ids: number[] = [];
        for (let i = 0; i < 30; i += 1) {
            ids.push(Number((await makeDraftOrder({ productId: Number(product.id), quantity: 1, price: 1_000_000 })).id));
        }
        const files = Math.floor(salesInvoicePdfDashboardLimit.requests / ids.length);
        for (let i = 0; i < files; i += 1) {
            (await client.get(path(ids.join(","), "packing_slip")).loginAs(owner)).assertStatus(200);
        }
        const rendered = renderer.documents.length;
        (await client.get(path(ids.join(","), "packing_slip")).loginAs(owner)).assertStatus(429);
        assert.lengthOf(renderer.documents, rendered);
    }).timeout(60_000);
});
