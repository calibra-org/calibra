import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { randomUUID } from "node:crypto";

import ProductVariationAttribute from "#models/product_variation_attribute";
import { createShopper } from "#tests/helpers/account";
import { createTaxableProduct, createVariation } from "#tests/helpers/cart";
import { createMember } from "#tests/helpers/members";
import { iranRegionId } from "#tests/helpers/orders";
import {
    createDraft,
    dataOf,
    errorOf,
    type InvoiceBody,
    markOpen,
    resetSalesInvoices,
    SALES_INVOICES,
    sendDocument,
    storedInvoice,
} from "#tests/helpers/sales_invoices";

import { createAttributeWithTerm } from "../catalog/helpers.js";

/**
 * The admin sales-invoice writes (`docs/invoices.md` §2.2, §2.4, §5.1): create with catalog defaults
 * and an idempotent `client_ref`, the money package's refusals with fields, draft saves (no version,
 * no event, same-content no-op), open saves (version bump, `updated` snapshot, stale version, kind
 * lock, still sendable), delete for drafts only, duplicate, and the role gate (staff and up).
 */
test.group("Admin sales invoices / writes", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
    });

    test("401 without a session or with a shopper token; staff may use it", async ({ client }) => {
        (await client.get(SALES_INVOICES)).assertStatus(401);
        (await client.post(SALES_INVOICES).json({})).assertStatus(401);
        const { user } = await createShopper();
        (await client.get(SALES_INVOICES).loginAs(user)).assertStatus(401);
        const staff = await createMember({ role: "staff", email: "staff@invoices.test" });
        (await client.get(SALES_INVOICES).loginAs(staff)).assertStatus(200);
    });

    test("create: a proforma takes its number, product rows default from the catalog, client_ref replays", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test", displayName: "سارا" });
        const product = await createTaxableProduct({ regularPrice: 12_000_000, salePrice: 11_000_000 });
        const clientRef = randomUUID();
        const body = {
            client_ref: clientRef,
            kind: "proforma",
            tax_enabled: false,
            buyer: { first_name: "علی", last_name: "رضایی" },
            notes_internal: "تماس تلفنی",
            lines: [
                { kind: "product", product_id: Number(product.id), quantity_milli: 2000 },
                { kind: "custom", name: "هزینهٔ نصب", quantity_milli: 1000, unit_price: 500_000 },
            ],
        };
        const res = await client.post(SALES_INVOICES).loginAs(owner).json(body);
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const doc = dataOf<InvoiceBody>(res.body());
        assert.equal(doc.status, "draft");
        assert.equal(doc.state, "draft");
        assert.isNumber(doc.proforma_number);
        assert.isNull(doc.invoice_number);
        assert.equal(doc.version, 1);
        assert.equal(doc.created_via, "admin");
        assert.equal(doc.created_by?.id, Number(owner.id));
        assert.equal(doc.lines[0]!.unit_price, 11_000_000);
        assert.equal(doc.lines[0]!.catalog_price, 11_000_000);
        assert.equal(doc.lines[0]!.unit, "عدد");
        assert.equal(doc.grand_total, 22_500_000);
        assert.equal(doc.totals.grand_total, 22_500_000);
        assert.isNull(doc.customer_id, "no phone, no customer");
        assert.equal(doc.validity_hours, 48);

        const replay = await client.post(SALES_INVOICES).loginAs(owner).json(body);
        replay.assertStatus(200);
        assert.equal(dataOf<InvoiceBody>(replay.body()).id, doc.id);
        const count = await db.from("sales_invoices").count("* as n").first();
        assert.equal(Number(count.n), 1);

        const events = await db.from("sales_invoice_events").where("invoice_id", doc.id).select("type");
        assert.deepEqual(
            events.map((e) => e.type),
            ["created"],
        );
        const audit = await db.from("admin_audit_log").where({ action: "sales_invoice.create", entity_id: doc.id }).first();
        assert.isNotNull(audit);
    });

    test("create refuses bad rows with the field: money step, unknown product, missing variation, bad phone", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const send = (lines: unknown[], extra: Record<string, unknown> = {}) =>
            client
                .post(SALES_INVOICES)
                .loginAs(owner)
                .json({ client_ref: randomUUID(), kind: "invoice", lines, ...extra });

        const step = await send([{ kind: "custom", name: "خدمات", quantity_milli: 1000, unit_price: 15 }]);
        step.assertStatus(422);
        assert.deepInclude(errorOf(step.body()), { code: "E_SALES_INVOICE_AMOUNT_STEP", field: "lines.0.unit_price", line: 0 });
        assert.isString(errorOf(step.body()).message);

        const unknown = await send([{ kind: "product", product_id: 999_999, quantity_milli: 1000 }]);
        unknown.assertStatus(422);
        assert.equal(errorOf(unknown.body()).code, "E_SALES_INVOICE_PRODUCT_NOT_FOUND");

        const variable = await createTaxableProduct({ regularPrice: 1_000_000, type: "variable" });
        const noVariation = await send([{ kind: "product", product_id: Number(variable.id), quantity_milli: 1000 }]);
        noVariation.assertStatus(422);
        assert.deepInclude(errorOf(noVariation.body()), {
            code: "E_SALES_INVOICE_VARIATION_REQUIRED",
            field: "lines.0.variation_id",
        });

        const variation = await createVariation(variable, 3_000_000);
        const ok = await send([
            { kind: "product", product_id: Number(variable.id), variation_id: Number(variation.id), quantity_milli: 1000 },
        ]);
        ok.assertStatus(201);
        assert.equal(dataOf<InvoiceBody>(ok.body()).lines[0]!.unit_price, 3_000_000);
        assert.isNull(dataOf<InvoiceBody>(ok.body()).proforma_number, "an invoice is numbered when paid");

        const phone = await send([], { buyer: { phone: "02188776655" } });
        phone.assertStatus(422);
        assert.deepInclude(errorOf(phone.body()), { code: "E_SALES_INVOICE_PHONE_INVALID", field: "buyer.phone" });

        const fraction = await send([{ kind: "custom", name: "پارچه", quantity_milli: 1500, unit_price: 100_000 }]);
        fraction.assertStatus(201);
    });

    test("a variation row is named by its product alone, and its terms sit beside the name", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const product = await createTaxableProduct({ regularPrice: 1_000_000, type: "variable" });
        const variation = await createVariation(product, 3_000_000);
        const { attribute, term } = await createAttributeWithTerm({
            code: `color_${Date.now()}`,
            attrFa: "رنگ",
            attrEn: "Color",
            term: { fa: "مشکی", en: "Black", slug: "black" },
        });
        await ProductVariationAttribute.create({ variationId: variation.id, attributeId: attribute.id, termId: term.id });
        const { name } = await db
            .from("product_translations")
            .where({ product_id: Number(product.id), locale: "fa" })
            .firstOrFail();

        const doc = await createDraft(client, owner, {
            lines: [
                { kind: "product", product_id: Number(product.id), variation_id: Number(variation.id), quantity_milli: 1000 },
            ],
        });
        const [line] = doc.lines;
        assert.equal(line!.name, name);
        assert.deepEqual(line!.variant_terms, [{ attribute: "رنگ", term: "مشکی" }]);
    });

    test("a catalog price between two Tomans starts the row at the nearest one, without a price warning", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const product = await createTaxableProduct({ regularPrice: 1_234_567 });
        const lines = [{ kind: "product", product_id: Number(product.id), quantity_milli: 1000 }];
        const doc = await createDraft(client, owner, { lines });
        assert.equal(doc.lines[0]!.unit_price, 1_234_570);
        assert.equal(doc.lines[0]!.catalog_price, 1_234_567);

        const codes = async (price: number) => {
            await db.from("products").where("id", Number(product.id)).update({ regular_price: price });
            const show = await client.get(`${SALES_INVOICES}/${doc.id}`).loginAs(owner);
            return dataOf<InvoiceBody>(show.body()).warnings.map((warning) => warning.code);
        };
        assert.notInclude(await codes(1_234_567), "price_changed");
        assert.notInclude(await codes(1_234_570), "price_changed");
        assert.include(await codes(1_300_000), "price_changed");

        const typed = await client
            .post(SALES_INVOICES)
            .loginAs(owner)
            .json({ client_ref: randomUUID(), kind: "proforma", lines: [{ ...lines[0], unit_price: 1_234_567 }] });
        typed.assertStatus(422);
        assert.equal(errorOf(typed.body()).code, "E_SALES_INVOICE_AMOUNT_STEP", "a typed price is never rounded");
    });

    test("refuses an address its order could not hold: a line above 255 characters, an unknown region", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const send = (address: Record<string, unknown>) =>
            client
                .post(SALES_INVOICES)
                .loginAs(owner)
                .json({
                    client_ref: randomUUID(),
                    kind: "proforma",
                    lines: [],
                    shipping: { mode: "amount", amount: 100_000 },
                    address: { recipient_name: "علی", address_line_1: "خیابان بهار", ...address },
                });
        for (const field of ["address_line_1", "address_line_2"]) {
            (await send({ [field]: "خ".repeat(256) })).assertStatus(422);
            (await send({ [field]: "خ".repeat(255) })).assertStatus(201);
        }
        const region_id = await iranRegionId();
        (await send({ region_id })).assertStatus(201);
        for (const wrong of [{ region_id: 999_999 }, { region_id, country: "TR" }]) {
            const res = await send(wrong);
            res.assertStatus(422);
            assert.deepInclude(errorOf(res.body()), {
                code: "E_SALES_INVOICE_REGION_NOT_FOUND",
                field: "address.region_id",
            });
        }
    });

    test("draft saves overwrite in place; a same-content save is a no-op; a kind switch numbers the proforma", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { kind: "invoice" });

        const save = await client
            .put(`${SALES_INVOICES}/${doc.id}`)
            .loginAs(owner)
            .json({ lines: [{ kind: "custom", name: "خدمات نصب", quantity_milli: 2000, unit_price: 2_500_000 }] });
        save.assertStatus(200);
        save.assertAgainstApiSpec();
        assert.isTrue(save.body().changed);
        assert.equal(save.body().data.version, 1);
        assert.equal(save.body().data.grand_total, 5_000_000);

        const same = await client
            .put(`${SALES_INVOICES}/${doc.id}`)
            .loginAs(owner)
            .json({ lines: [{ kind: "custom", name: "خدمات نصب", quantity_milli: 2000, unit_price: 2_500_000 }] });
        same.assertStatus(200);
        assert.isFalse(same.body().changed);

        const note = await client.put(`${SALES_INVOICES}/${doc.id}`).loginAs(owner).json({ notes_internal: "پیگیری فردا" });
        assert.isTrue(note.body().changed);
        assert.equal(note.body().data.notes_internal, "پیگیری فردا");

        const kind = await client.put(`${SALES_INVOICES}/${doc.id}`).loginAs(owner).json({ kind: "proforma" });
        kind.assertStatus(200);
        assert.equal(kind.body().data.kind, "proforma");
        assert.isNumber(kind.body().data.proforma_number);

        const back = await client.put(`${SALES_INVOICES}/${doc.id}`).loginAs(owner).json({ kind: "invoice" });
        back.assertStatus(200);
        assert.equal(back.body().data.kind, "invoice");
        assert.isNull(back.body().data.proforma_number, "a direct invoice never names a proforma it was not issued as");

        const events = await db.from("sales_invoice_events").where("invoice_id", doc.id).orderBy("id").select("type");
        assert.deepEqual(
            events.map((e) => e.type),
            ["created", "kind_changed", "kind_changed"],
        );
    });

    test("open saves bump the version with a snapshot; stale versions, kind changes and paid documents refuse", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: "09121234567", first_name: "علی" } });
        assert.isNumber(doc.customer_id);
        await markOpen(doc.id);

        const lines = [{ kind: "custom", name: "خدمات نصب", quantity_milli: 1000, unit_price: 3_000_000 }];
        const save = await client.put(`${SALES_INVOICES}/${doc.id}`).loginAs(owner).json({ lines, expected_version: 1 });
        save.assertStatus(200);
        save.assertAgainstApiSpec();
        assert.equal(save.body().data.version, 2);
        assert.equal(save.body().data.state, "open");

        const updated = await db.from("sales_invoice_events").where({ invoice_id: doc.id, type: "updated" }).first();
        assert.equal(updated.version, 2);
        assert.equal(updated.payload.snapshot.totals.grand_total, 3_000_000);
        assert.deepEqual(updated.payload.changes.grand_total, [2_500_000, 3_000_000]);

        const same = await client.put(`${SALES_INVOICES}/${doc.id}`).loginAs(owner).json({ lines, expected_version: 2 });
        assert.isFalse(same.body().changed);
        assert.equal(same.body().data.version, 2);

        const stale = await client
            .put(`${SALES_INVOICES}/${doc.id}`)
            .loginAs(owner)
            .json({ lines: [{ ...lines[0], unit_price: 4_000_000 }], expected_version: 1 });
        stale.assertStatus(409);
        assert.deepInclude(errorOf(stale.body()), { code: "E_SALES_INVOICE_VERSION_CONFLICT", version: 2 });

        const kind = await client.put(`${SALES_INVOICES}/${doc.id}`).loginAs(owner).json({ kind: "invoice" });
        kind.assertStatus(409);
        assert.equal(errorOf(kind.body()).code, "E_SALES_INVOICE_KIND_LOCKED");

        const empty = await client.put(`${SALES_INVOICES}/${doc.id}`).loginAs(owner).json({ lines: [] });
        empty.assertStatus(422);
        assert.equal(errorOf(empty.body()).code, "E_SALES_INVOICE_EMPTY");

        const version = await client.get(`${SALES_INVOICES}/${doc.id}/versions/2`).loginAs(owner);
        version.assertStatus(200);
        version.assertAgainstApiSpec();
        assert.equal(version.body().data.version, 2);
        assert.equal(version.body().data.customer_id, doc.customer_id);
        (await client.get(`${SALES_INVOICES}/${doc.id}/versions/1`).loginAs(owner)).assertStatus(404);

        await db.from("sales_invoices").where("id", doc.id).update({ status: "cancelled", cancelled_at: new Date() });
        const locked = await client.put(`${SALES_INVOICES}/${doc.id}`).loginAs(owner).json({ lines: [] });
        locked.assertStatus(409);
        assert.equal(errorOf(locked.body()).code, "E_SALES_INVOICE_LOCKED");
    });

    test("a draft written since the editor loaded it refuses the stale save", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner);
        const loaded = (await client.get(`${SALES_INVOICES}/${doc.id}`).loginAs(owner)).body().data.updated_at as string;
        const put = (body: Record<string, unknown>) => client.put(`${SALES_INVOICES}/${doc.id}`).loginAs(owner).json(body);

        const first = await put({ notes_customer: "تحویل عصر", expected_updated_at: loaded });
        first.assertStatus(200);
        first.assertAgainstApiSpec();

        const stale = await put({ notes_customer: "تحویل صبح", expected_updated_at: loaded });
        stale.assertStatus(409);
        assert.equal(errorOf(stale.body()).code, "E_SALES_INVOICE_VERSION_CONFLICT");

        const fresh = await put({ notes_customer: "تحویل صبح", expected_updated_at: first.body().data.updated_at });
        fresh.assertStatus(200);
        assert.equal(fresh.body().data.notes_customer, "تحویل صبح");
        (await put({ notes_customer: "بدون بررسی" })).assertStatus(200);
        (await put({ expected_updated_at: "yesterday" })).assertStatus(422);
    });

    test("delete removes drafts only; duplicate copies any document into a new draft", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const draft = await createDraft(client, owner);
        (await client.delete(`${SALES_INVOICES}/${draft.id}`).loginAs(owner)).assertStatus(204);
        (await client.get(`${SALES_INVOICES}/${draft.id}`).loginAs(owner)).assertStatus(404);

        const sent = await createDraft(client, owner, { buyer: { phone: "09121234567" } });
        await markOpen(sent.id);
        const refused = await client.delete(`${SALES_INVOICES}/${sent.id}`).loginAs(owner);
        refused.assertStatus(409);
        assert.equal(errorOf(refused.body()).code, "E_SALES_INVOICE_NOT_DRAFT");

        const copy = await client.post(`${SALES_INVOICES}/${sent.id}/duplicate`).loginAs(owner);
        copy.assertStatus(201);
        copy.assertAgainstApiSpec();
        const body = dataOf<InvoiceBody>(copy.body());
        assert.notEqual(body.id, sent.id);
        assert.equal(body.status, "draft");
        assert.equal(body.grand_total, sent.grand_total);
        assert.equal(body.customer_id, sent.customer_id);
        assert.isFalse(body.customer_created_here);
        assert.notEqual(body.proforma_number, sent.proforma_number);
        const event = await db.from("sales_invoice_events").where({ invoice_id: body.id, type: "duplicated_from" }).first();
        assert.equal(event.payload.source_id, sent.id);

        await db.from("customers").where("id", sent.customer_id!).update({ deleted_at: new Date() });
        const orphan = await client.post(`${SALES_INVOICES}/${sent.id}/duplicate`).loginAs(owner);
        orphan.assertStatus(201);
        assert.isNull(dataOf<InvoiceBody>(orphan.body()).customer_id, "a deleted customer is not carried over");
        await sendDocument(client, owner, dataOf<InvoiceBody>(orphan.body()).id);
        const resolved = await storedInvoice(dataOf<InvoiceBody>(orphan.body()).id);
        assert.isNotNull(resolved.customer_id);
        assert.notEqual(Number(resolved.customer_id), sent.customer_id);
    });

    test("show answers warnings and the link state; events hide the snapshot and name the actor", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test", displayName: "سارا محمدی" });
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const doc = await createDraft(client, owner, {
            buyer: { phone: "09121234567" },
            lines: [{ kind: "product", product_id: Number(product.id), quantity_milli: 1000, unit_price: 900_000 }],
        });
        await db.from("products").where("id", Number(product.id)).update({ deleted_at: new Date() });

        const show = await client.get(`${SALES_INVOICES}/${doc.id}`).loginAs(owner);
        show.assertStatus(200);
        show.assertAgainstApiSpec();
        const body = dataOf<InvoiceBody & { link: { minted: boolean } }>(show.body());
        assert.isFalse(body.link.minted);
        assert.includeDeepMembers(
            body.warnings.map((w) => w.code),
            ["product_deleted"],
        );

        await markOpen(doc.id);
        const resave = await client
            .put(`${SALES_INVOICES}/${doc.id}`)
            .loginAs(owner)
            .json({
                lines: [{ id: body.lines[0]!.id, kind: "product", product_id: Number(product.id), quantity_milli: 2000 }],
            });
        resave.assertStatus(200);
        assert.equal(resave.body().data.lines[0].unit_price, 900_000, "a stored row keeps its price and snapshot");

        const events = await client.get(`${SALES_INVOICES}/${doc.id}/events`).loginAs(owner);
        events.assertStatus(200);
        events.assertAgainstApiSpec();
        const list = events.body().data as Array<{
            type: string;
            has_snapshot: boolean;
            payload: Record<string, unknown>;
            actor: { name: string };
        }>;
        const updated = list.find((e) => e.type === "updated")!;
        assert.isTrue(updated.has_snapshot);
        assert.notProperty(updated.payload, "snapshot");
        assert.equal(updated.actor.name, "سارا محمدی");
    });
});
