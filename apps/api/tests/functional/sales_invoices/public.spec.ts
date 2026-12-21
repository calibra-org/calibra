import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { createTaxableProduct } from "#tests/helpers/cart";
import { createMember } from "#tests/helpers/members";
import { resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";
import { resetWithMockGateway } from "#tests/helpers/mock_psp";
import { iranRegionId } from "#tests/helpers/orders";
import {
    createDraft,
    dataOf,
    errorOf,
    eventTypes,
    pay,
    publicPath,
    resetSalesInvoices,
    SALES_INVOICES,
    sendDocument,
    storedInvoice,
} from "#tests/helpers/sales_invoices";

/** A document through its link (`docs/invoices.md` §5.2, §11): what it shows, what it hides, and who counts as a view. */

const BROWSER = "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36";
const PHONE = "09121234567";

const ADDRESS = {
    first_name: "زهرا",
    last_name: "محمدی",
    address_line_1: "خیابان ولیعصر، کوچهٔ لاله",
    city: "تهران",
    postcode: "۱۲۳۴۵۶۷۸۹۰",
    plaque: "۱۲",
    phone: "۰۹۳۵۱۲۳۴۵۶۷",
};

test.group("Public sales invoice", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
        await resetWithMockGateway();
        await resetMessaging();
        await limiter.clear(["memory"]);
        return () => restoreMessagingDefaults();
    });

    test("shows the document, masked, and writes nothing", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const doc = await createDraft(client, owner, {
            buyer: { phone: PHONE, first_name: "علی", last_name: "رضایی", national_code: "0499370899" },
            notes_internal: "مشتری بدحساب",
            notes_customer: "تحویل فردا",
            lines: [
                { kind: "product", product_id: Number(product.id), quantity_milli: 2000 },
                { kind: "custom", name: "نصب", unit: "ساعت", quantity_milli: 1500, unit_price: 200_000 },
            ],
        });
        const { token } = await sendDocument(client, owner, doc.id);
        const before = await storedInvoice(doc.id);
        const events = await eventTypes(doc.id);

        const res = await client.get(publicPath(token)).header("User-Agent", BROWSER);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.header("cache-control"), "private, no-store");
        assert.equal(res.header("x-robots-tag"), "noindex");
        const body = dataOf<Record<string, any>>(res.body());
        assert.equal(body.state, "open");
        assert.equal(body.totals.grand_total, 2_300_000);
        assert.equal(body.notes_customer, "تحویل فردا");
        assert.lengthOf(
            body.payment_methods.filter((m: { code: string }) => m.code === "mock"),
            1,
        );
        assert.isFalse(body.payment_methods.some((m: { code: string }) => m.code === "cod" || m.code === "bank_transfer"));
        assert.isString(body.lines[0].product_slug);
        assert.isNull(body.order_number);
        assert.closeTo(new Date(body.server_time).getTime(), Date.now(), 10_000);
        assert.equal(body.buyer.national_code_masked, "******0899");

        const raw = JSON.stringify(body);
        for (const secret of ["1234567", "0499370899", "بدحساب", "customer_id", "catalog_price", "stock", "email"]) {
            assert.notInclude(raw, secret);
        }
        assert.deepEqual(await storedInvoice(doc.id), before);
        assert.deepEqual(await eventTypes(doc.id), events);
    });

    test("unknown, malformed, replaced and draft links are one 404, and cost double", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: PHONE } });
        const { token } = await sendDocument(client, owner, doc.id);
        const rotated = await client.post(`${SALES_INVOICES}/${doc.id}/rotate-link`).loginAs(owner);
        rotated.assertStatus(200);
        await limiter.clear(["memory"]);

        const bodies: string[] = [];
        for (const link of ["A".repeat(22), "nope", token]) {
            const res = await client.get(publicPath(link));
            res.assertStatus(404);
            assert.equal(errorOf(res.body()).code, "E_SALES_INVOICE_NOT_FOUND");
            bodies.push(JSON.stringify(res.body()));
        }
        assert.lengthOf(new Set(bodies), 1);
        let calls = 3;
        while ((await client.get(publicPath("A".repeat(22)))).status() === 404) calls += 1;
        assert.isAtMost(calls, 31, "60 units a minute, two per unknown link");
        (await client.post(publicPath("nope", "view")).json({ version: 1 })).assertStatus(404);
        (await pay(client, "nope", 1)).assertStatus(404);
    });

    test("a cancelled document keeps its page and offers no payment", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: PHONE } });
        const { token } = await sendDocument(client, owner, doc.id);
        (await client.post(`${SALES_INVOICES}/${doc.id}/cancel`).loginAs(owner).json({})).assertStatus(200);
        const body = dataOf<Record<string, any>>((await client.get(publicPath(token))).body());
        assert.equal(body.state, "cancelled");
        assert.lengthOf(body.payment_methods, 0);
        assert.isString(body.cancelled_at);
    });

    test("the view beacon counts a person once per version, and never a preview fetcher", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: PHONE } });
        const { token } = await sendDocument(client, owner, doc.id);
        const view = (agent: string, version = 1) =>
            client.post(publicPath(token, "view")).header("User-Agent", agent).json({ version });

        for (const agent of ["TelegramBot (like TwitterBot)", "WhatsApp/2.24", "facebookexternalhit/1.1"]) {
            (await view(agent)).assertStatus(204);
        }
        assert.equal((await storedInvoice(doc.id)).view_count, 0);
        assert.notInclude(await eventTypes(doc.id), "viewed");

        (await view(BROWSER)).assertStatus(204);
        (await view(BROWSER)).assertStatus(204);
        (await view(BROWSER, 9)).assertStatus(204);
        let row = await storedInvoice(doc.id);
        assert.equal(row.view_count, 1);
        assert.isNotNull(row.first_viewed_at);
        assert.lengthOf(
            (await eventTypes(doc.id)).filter((type) => type === "viewed"),
            1,
        );

        await db.rawQuery("UPDATE sales_invoices SET last_viewed_at = now() - interval '6 minutes' WHERE id = ?", [doc.id]);
        (await view(BROWSER)).assertStatus(204);
        row = await storedInvoice(doc.id);
        assert.equal(row.view_count, 2);
        assert.lengthOf(
            (await eventTypes(doc.id)).filter((type) => type === "viewed"),
            1,
        );
    });

    test("the customer fills a missing address once, without a new version, then pays", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const gateway = await db.from("payment_gateways").where("code", "mock").firstOrFail();
        const doc = await createDraft(client, owner, {
            buyer: { phone: PHONE },
            lines: [{ kind: "product", product_id: Number(product.id), quantity_milli: 1000 }],
            shipping: { mode: "amount", title: "پیک", amount: 300_000 },
        });
        const { token } = await sendDocument(client, owner, doc.id);
        const region_id = await iranRegionId();

        const early = await pay(client, token, Number(gateway.id));
        early.assertStatus(422);
        assert.equal(errorOf(early.body()).code, "E_SALES_INVOICE_ADDRESS_REQUIRED");
        (await client.post(publicPath(token, "address")).json({ ...ADDRESS, region_id, postcode: "12" })).assertStatus(422);

        const saved = await client.post(publicPath(token, "address")).json({ ...ADDRESS, region_id });
        saved.assertStatus(200);
        saved.assertAgainstApiSpec();
        const body = dataOf<Record<string, any>>(saved.body());
        assert.equal(body.version, 1);
        assert.equal(body.address.recipient_name, "زهرا محمدی");
        assert.equal(body.address.postcode, "1234567890");
        assert.notInclude(JSON.stringify(body), '1234567"');
        const row = await storedInvoice(doc.id);
        assert.equal(row.address.source, "customer");
        assert.equal(row.address.recipient_phone, "09351234567");
        assert.include(await eventTypes(doc.id), "address_added");

        const again = await client.post(publicPath(token, "address")).json({ ...ADDRESS, region_id });
        again.assertStatus(409);
        assert.equal(errorOf(again.body()).code, "E_SALES_INVOICE_ADDRESS_LOCKED");

        const paid = await pay(client, token, Number(gateway.id));
        paid.assertStatus(200);
        assert.equal(dataOf<{ outcome: string }>(paid.body()).outcome, "redirect");
        const order = await db.from("orders").orderBy("id", "desc").firstOrFail();
        const shipping = await db.from("order_addresses").where({ order_id: order.id, kind: "shipping" }).firstOrFail();
        assert.equal(shipping.last_name, "محمدی");
    });

    test("a sale with no delivery takes no address", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: PHONE } });
        const { token } = await sendDocument(client, owner, doc.id);
        const res = await client.post(publicPath(token, "address")).json({ ...ADDRESS, region_id: await iranRegionId() });
        res.assertStatus(409);
        assert.equal(errorOf(res.body()).code, "E_SALES_INVOICE_ADDRESS_LOCKED");
    });
});
