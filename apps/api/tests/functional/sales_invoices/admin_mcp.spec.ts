import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { randomUUID } from "node:crypto";

import Customer from "#models/customer";
import { createGrant, grantRequest, requestLog, resetMcp } from "#tests/helpers/mcp";
import { createMember } from "#tests/helpers/members";
import { iranRegionId } from "#tests/helpers/orders";
import { createDraft, errorOf, markOpen, resetSalesInvoices, SALES_INVOICES, sendDocument } from "#tests/helpers/sales_invoices";

/**
 * A member's AI app on the sales-invoice routes (`docs/invoices.md` §5.5): drafts only, no type change,
 * no buyer-phone change once a customer is linked, DLP on the shopper-visible text, never a customer
 * lookup or creation, `created_via = mcp`, masked write answers and the dashboard-only routes.
 */
test.group("Admin sales invoices / AI apps", (group) => {
    group.each.setup(async () => {
        await resetMcp();
        await resetSalesInvoices();
    });

    test("a grant writes drafts as typed, never resolves the buyer, and its answers are masked", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const grant = await createGrant(owner);
        await Customer.create({
            userId: null,
            firstName: "علی",
            lastName: "رضایی",
            phone: "+989121234567",
            countryDefault: "IR",
            isPayingCustomer: false,
            status: "active",
        });

        const res = await grantRequest(client, "post", SALES_INVOICES, grant).json({
            client_ref: randomUUID(),
            kind: "proforma",
            buyer: { phone: "09121234567", first_name: "علی", national_code: "0013542419" },
            lines: [{ kind: "custom", name: "مشاوره خرید", quantity_milli: 1000, unit_price: 1_000_000 }],
        });
        res.assertStatus(201);
        const body = res.body().data;
        assert.isNull(body.customer_id, "no identity oracle: the buyer is stored as typed");
        assert.equal(body.created_via, "mcp");
        assert.notProperty(body.buyer, "phone");
        assert.notProperty(body.buyer, "national_code");
        assert.equal(body.buyer.first_name, "علی");
        const row = await db.from("sales_invoices").where("id", body.id).first();
        assert.equal(row.buyer.phone, "+989121234567");
        const event = await db.from("sales_invoice_events").where({ invoice_id: body.id, type: "created" }).first();
        assert.equal(event.actor_kind, "ai");

        const kind = await grantRequest(client, "put", `${SALES_INVOICES}/${body.id}`, grant).json({ kind: "invoice" });
        kind.assertStatus(422);
        assert.deepInclude(errorOf(kind.body()), { code: "E_MCP_FIELD_FORBIDDEN", field: "kind" });

        const leak = await grantRequest(client, "put", `${SALES_INVOICES}/${body.id}`, grant).json({
            notes_customer: "برای تخفیف بیشتر به 09123334455 پیام بدهید",
        });
        leak.assertStatus(422);
        assert.deepInclude(errorOf(leak.body()), { code: "E_MCP_FIELD_FORBIDDEN", field: "notes_customer" });

        const rowLeak = await grantRequest(client, "put", `${SALES_INVOICES}/${body.id}`, grant).json({
            lines: [{ kind: "custom", name: "ارزان‌تر در digikala.com", quantity_milli: 1000, unit_price: 1_000_000 }],
        });
        rowLeak.assertStatus(422);
        assert.equal(errorOf(rowLeak.body()).field, "lines.0.name");

        const ok = await grantRequest(client, "put", `${SALES_INVOICES}/${body.id}`, grant).json({
            notes_customer: "ارسال رایگان",
        });
        ok.assertStatus(200);
        assert.isNull(ok.body().data.customer_id);
    });

    test("a grant changes drafts only and never the phone of a linked buyer; delete and duplicate stay in the dashboard", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const grant = await createGrant(owner);
        const linked = await createDraft(client, owner, { buyer: { phone: "09121234567" } });
        assert.isNumber(linked.customer_id);

        const phone = await grantRequest(client, "put", `${SALES_INVOICES}/${linked.id}`, grant).json({
            buyer: { phone: "09125556677" },
        });
        phone.assertStatus(422);
        assert.equal(errorOf(phone.body()).field, "buyer.phone");

        const other = await Customer.create({
            userId: null,
            firstName: "مینا",
            lastName: "کاظمی",
            phone: "+989128889900",
            countryDefault: "IR",
            isPayingCustomer: false,
            status: "active",
        });
        const move = await grantRequest(client, "put", `${SALES_INVOICES}/${linked.id}`, grant).json({
            customer_id: Number(other.id),
        });
        move.assertStatus(422);
        assert.deepInclude(errorOf(move.body()), { code: "E_MCP_FIELD_FORBIDDEN", field: "customer_id" });
        const clear = await grantRequest(client, "put", `${SALES_INVOICES}/${linked.id}`, grant).json({ customer_id: null });
        clear.assertStatus(422);

        const rename = await grantRequest(client, "put", `${SALES_INVOICES}/${linked.id}`, grant).json({
            buyer: { first_name: "علی", last_name: "رضایی" },
        });
        rename.assertStatus(200);
        assert.equal(rename.body().data.buyer.last_name, "رضایی");
        assert.equal(rename.body().data.customer_id, linked.customer_id);
        const renamed = await db.from("sales_invoices").where("id", linked.id).first();
        assert.equal(renamed.buyer.phone, "+989121234567", "a grant's buyer is merged: the phone it never saw stays");

        await markOpen(linked.id);
        const open = await grantRequest(client, "put", `${SALES_INVOICES}/${linked.id}`, grant).json({ notes_customer: "x" });
        open.assertStatus(403);
        assert.equal(errorOf(open.body()).code, "E_MCP_DRAFT_ONLY");

        const read = await grantRequest(client, "get", `${SALES_INVOICES}/${linked.id}`, grant);
        read.assertStatus(200);
        assert.equal(read.body().data.buyer.phone, "+989121234567", "a read is counted, not masked");

        for (const [method, url] of [
            ["delete", `${SALES_INVOICES}/${linked.id}`],
            ["post", `${SALES_INVOICES}/${linked.id}/duplicate`],
            ["get", `${SALES_INVOICES}/customer-match?phone=09121234567`],
        ] as const) {
            const res = await grantRequest(client, method, url, grant);
            assert.equal(res.status(), 403, url);
        }
    });

    test("a grant reads a sent and cancelled document's history without the texted number or the reason", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const grant = await createGrant(owner);
        const doc = await createDraft(client, owner, { buyer: { phone: "09121234567", first_name: "علی" } });
        await client.post(`${SALES_INVOICES}/${doc.id}/send`).loginAs(owner).json({ sms: true });
        await client.post(`${SALES_INVOICES}/${doc.id}/cancel`).loginAs(owner).json({ reason: "علی رضایی منصرف شد" });

        const res = await grantRequest(client, "get", `${SALES_INVOICES}/${doc.id}/events`, grant);
        res.assertStatus(200);
        const rows = res.body().data as Array<{ type: string; payload: Record<string, unknown> }>;
        const payloadOf = (type: string) => rows.find((row) => row.type === type)!.payload;
        assert.deepEqual(payloadOf("sent"), { sms: "queued" });
        assert.deepEqual(payloadOf("cancelled"), {});

        const member = await client.get(`${SALES_INVOICES}/${doc.id}/events`).loginAs(owner);
        const cancelled = member.body().data.find((row: { type: string }) => row.type === "cancelled");
        assert.equal(cancelled.payload.reason, "علی رضایی منصرف شد", "members read the whole history");
    });

    test("a grant that names a customer links the id only and never reads the name; counts refuse a buyer search", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const grant = await createGrant(owner);
        const someone = await Customer.create({
            userId: null,
            firstName: "مینا",
            lastName: "کاظمی",
            phone: "+989128889900",
            countryDefault: "IR",
            isPayingCustomer: false,
            status: "active",
        });

        const res = await grantRequest(client, "post", SALES_INVOICES, grant).json({
            client_ref: randomUUID(),
            kind: "proforma",
            customer_id: Number(someone.id),
            lines: [{ kind: "custom", name: "مشاوره خرید", quantity_milli: 1000, unit_price: 1_000_000 }],
        });
        res.assertStatus(201);
        const body = res.body().data;
        assert.equal(body.customer_id, Number(someone.id));
        assert.notEqual(body.buyer.first_name, "مینا", "the answer never carries the customer's name for free");
        assert.notEqual(body.buyer.last_name, "کاظمی");
        const row = await db.from("sales_invoices").where("id", body.id).first();
        assert.isNotOk(row.buyer.first_name, "the typed buyer is kept as sent");

        const search = await grantRequest(client, "get", `${SALES_INVOICES}/counts?q=09128889900`, grant);
        search.assertStatus(422);
        assert.deepInclude(errorOf(search.body()), { code: "E_MCP_FIELD_FORBIDDEN", field: "q" });
        const plain = await grantRequest(client, "get", `${SALES_INVOICES}/counts`, grant);
        plain.assertStatus(200);
        const dashboard = await client.get(`${SALES_INVOICES}/counts?q=09128889900`).loginAs(owner);
        dashboard.assertStatus(200);
    });

    test("a draft with no customer is counted when read, and logs no customer id", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const grant = await createGrant(owner);
        const created = await grantRequest(client, "post", SALES_INVOICES, grant).json({
            client_ref: randomUUID(),
            kind: "invoice",
            buyer: { first_name: "علی", phone: "09121234567" },
            lines: [{ kind: "custom", name: "نصب", quantity_milli: 1500, unit_price: 200_000 }],
        });
        created.assertStatus(201);
        const linked = await createDraft(client, owner, { buyer: { phone: "09127654321" } });

        const list = await grantRequest(client, "get", `${SALES_INVOICES}?tab=draft&filter[]=kind:eq:invoice`, grant);
        list.assertStatus(200);
        assert.deepEqual(
            list.body().data.map((row: { id: number }) => row.id),
            [created.body().data.id],
        );
        const all = await grantRequest(client, "get", SALES_INVOICES, grant);
        all.assertStatus(200);

        const reads = (await requestLog(grant.id)).filter((row) => row.route_name === "admin.sales_invoices.index");
        assert.deepEqual(
            reads.map((row) => [Number(row.pii_rows), (row.pii_entity_ids as string[]).map(Number)]),
            [
                [1, []],
                [2, [linked.customer_id]],
            ],
        );
    });

    test("a repeated client_ref answers 200 with the document as it is now, never 201", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const grant = await createGrant(owner);
        const body = {
            client_ref: randomUUID(),
            kind: "proforma",
            buyer: { phone: "09121234567" },
            lines: [{ kind: "custom", name: "نصب", quantity_milli: 1000, unit_price: 200_000 }],
        };
        const first = await grantRequest(client, "post", SALES_INVOICES, grant).json(body);
        first.assertStatus(201);
        await sendDocument(client, owner, first.body().data.id);
        const other = { ...body, lines: [{ ...body.lines[0]!, name: "مشاوره" }] };
        const again = await grantRequest(client, "post", SALES_INVOICES, grant).json(other);
        again.assertStatus(200);
        assert.equal(again.body().data.id, first.body().data.id);
        assert.equal(again.body().data.state, "open");
        assert.equal(again.body().data.lines[0].name, "نصب");
    });

    test("a picked province reads by name, on the document and on a version", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const grant = await createGrant(owner);
        const doc = await createDraft(client, owner, {
            buyer: { phone: "09121234567" },
            shipping: { mode: "amount", title: "پیک", amount: 300_000 },
            address: { recipient_name: "علی", region_id: await iranRegionId(), city: "تهران", address_line_1: "خیابان بهار" },
        });
        await sendDocument(client, owner, doc.id);
        for (const path of ["", "/versions/1"]) {
            const member = await client.get(`${SALES_INVOICES}/${doc.id}${path}`).loginAs(owner);
            member.assertStatus(200);
            member.assertAgainstApiSpec();
            const res = await grantRequest(client, "get", `${SALES_INVOICES}/${doc.id}${path}`, grant).header(
                "accept-language",
                "fa",
            );
            res.assertStatus(200);
            assert.isNull(res.body().data.address.region_text);
            assert.equal(res.body().data.address.region, "تهران", path);
        }
    });

    test("a grant's save against an old updated_at is refused, and one against the current keeps a row's snapshot", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const grant = await createGrant(owner);
        const draft = await createDraft(client, owner);
        const url = `${SALES_INVOICES}/${draft.id}`;
        const read = (await grantRequest(client, "get", url, grant)).body().data;
        const line = read.lines[0];
        const lines = [
            {
                id: line.id,
                kind: line.kind,
                name: line.name,
                sku: line.sku,
                unit: line.unit,
                quantity_milli: 2000,
                unit_price: line.unit_price,
                discount: line.discount,
                tax_rate_bp: line.tax_rate_bp,
                note: line.note,
            },
        ];
        const saved = await grantRequest(client, "put", url, grant).json({ expected_updated_at: read.updated_at, lines });
        saved.assertStatus(200);
        assert.isTrue(saved.body().changed);
        assert.equal(saved.body().data.lines[0].quantity_milli, 2000);
        assert.equal(saved.body().data.lines[0].tax_rate_bp, line.tax_rate_bp);

        const stale = await grantRequest(client, "put", url, grant).json({
            expected_updated_at: "2020-01-01T00:00:00.000Z",
            notes_customer: "ارسال رایگان",
        });
        stale.assertStatus(409);
        assert.equal(errorOf(stale.body()).code, "E_SALES_INVOICE_VERSION_CONFLICT");
    });
});
