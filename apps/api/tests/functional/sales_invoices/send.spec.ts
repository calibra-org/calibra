import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { createHash } from "node:crypto";

import { OrderStatus } from "#enums/order_status";
import { PaymentAttemptStatus } from "#enums/payment_attempt_status";
import Order from "#models/order";
import PaymentAttempt from "#models/payment_attempt";
import PaymentGateway from "#models/payment_gateway";
import { mockSmsGateway } from "#services/mock_sms/mock_sms_gateway";
import env from "#start/env";
import { createShopper } from "#tests/helpers/account";
import { createMember } from "#tests/helpers/members";
import { deliveries, resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";
import {
    createDraft,
    dataOf,
    errorOf,
    type InvoiceBody,
    resetSalesInvoices,
    SALES_INVOICES,
} from "#tests/helpers/sales_invoices";

/**
 * Sending a sales invoice and managing its link (`docs/invoices.md` §2.2, §2.5, §5.1, §9.1): the first
 * send mints the link, starts the window, resolves the customer and numbers a direct invoice; a resend
 * keeps the link; the SMS goes through the messaging engine with the link only in the encrypted secret;
 * renew keeps the token and opens a new window; rotate replaces the token; cancel withdraws.
 */

interface SendBody {
    data: InvoiceBody & {
        last_sms: { type: string; status: string; recipient: string } | null;
        sms_preview: { text: string; parts: number; exact: boolean } | null;
        expires_at: string | null;
        sms_recipient: string | null;
        cancel_reason: string | null;
    };
    link: { url: string; expires_at: string | null; share: { message: string; whatsapp_url: string } } | null;
    sms: { status: string; delivery_id?: number; reason?: string };
}

const PHONE = "09121234567";

const send = (id: number) => `${SALES_INVOICES}/${id}/send`;
const tokenOf = (url: string) => url.split("/i/")[1]!;

async function stored(id: number) {
    return db.from("sales_invoices").where("id", id).firstOrFail();
}

/** Links an open document to a pending order whose payment attempt still waits for the gateway. */
async function startPaying(id: number): Promise<PaymentAttempt> {
    const gateway = await PaymentGateway.findByOrFail("code", "zarinpal");
    const order = await Order.create({
        orderNumber: Date.now() % 1_000_000_000,
        orderKey: `si_${id}_${Date.now()}`,
        status: OrderStatus.Pending,
        currency: "IRR",
        currencyDisplay: "IRT",
        pricesIncludeTax: true,
        createdVia: "sales_invoice",
        paymentGatewayIdSnapshot: gateway.id,
        paymentMethodCodeSnapshot: gateway.code,
        paymentMethodTitleSnapshot: gateway.code,
        itemsTotal: 2_500_000,
        grandTotal: 2_500_000,
    });
    const attempt = new PaymentAttempt();
    attempt.orderId = order.id;
    attempt.gatewayId = gateway.id;
    attempt.gatewayCodeSnapshot = gateway.code;
    attempt.amountMinor = 2_500_000;
    attempt.currency = "IRR";
    attempt.status = PaymentAttemptStatus.AwaitingCallback;
    attempt.gatewayPayload = {};
    await attempt.save();
    await db.from("sales_invoices").where("id", id).update({ order_id: order.id });
    return attempt;
}

test.group("Admin sales invoices / send", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
        await resetMessaging();
        await limiter.clear(["memory"]);
        return () => restoreMessagingDefaults();
    });

    test("401 without a session or with a shopper token; staff may send", async ({ client }) => {
        const staff = await createMember({ role: "staff", email: "staff@invoices.test" });
        const doc = await createDraft(client, staff, { buyer: { phone: PHONE } });
        (await client.post(send(doc.id)).json({ sms: false })).assertStatus(401);
        const { user } = await createShopper();
        (await client.post(send(doc.id)).loginAs(user).json({ sms: false })).assertStatus(401);
        (await client.post(send(doc.id)).loginAs(staff).json({ sms: false })).assertStatus(200);
    });

    test("first send with SMS: link, window, customer, the SMS row and its text", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: PHONE, first_name: "علی" } });
        const res = await client.post(send(doc.id)).loginAs(owner).json({ sms: true });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body() as SendBody;
        assert.equal(body.data.status, "open");
        assert.isNull(body.data.invoice_number, "a proforma keeps its proforma number only");
        assert.isNotNull(body.data.customer_id);
        assert.match(body.link!.url, /\/i\/[A-Za-z0-9_-]{22}$/);
        assert.include(body.link!.share.message, "علی");
        assert.include(body.link!.share.whatsapp_url, "989121234567");

        const row = await stored(doc.id);
        const token = tokenOf(body.link!.url);
        assert.equal(Buffer.from(row.token_hash).toString("hex"), createHash("sha256").update(token).digest("hex"));
        assert.isNotNull(row.token_ciphertext);
        assert.notInclude(String(row.token_ciphertext), token);
        const hours = (new Date(row.expires_at).getTime() - new Date(row.window_started_at).getTime()) / 3_600_000;
        assert.equal(hours, 48);
        assert.equal(row.sms_recipient, "+989121234567");

        assert.properties(body.sms, ["delivery_id", "status"]);
        const [delivery] = await deliveries({ type: "sales_invoice_sent" });
        assert.equal(delivery!.idempotency_key.startsWith(`sales_invoice:${doc.id}:send:`), true);
        assert.equal(body.data.last_sms?.type, "sales_invoice_sent");
        assert.notInclude(body.data.last_sms!.recipient, "1234567");
        const texted = mockSmsGateway.list({ phone: PHONE });
        assert.lengthOf(texted, 1);
        assert.include(texted[0]!.text, body.link!.url);

        const events = await db.from("sales_invoice_events").where("invoice_id", doc.id).select("type");
        assert.deepEqual(
            events.map((e) => e.type),
            ["created", "sent"],
        );
        const audit = await db.from("admin_audit_log").where("action", "sales_invoice.send").first();
        assert.isNotNull(audit);
    });

    test("a direct invoice is numbered at its first send; validity_hours counts on the first send", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { kind: "invoice", buyer: { phone: PHONE } });
        assert.isNull(doc.invoice_number);
        const res = await client.post(send(doc.id)).loginAs(owner).json({ sms: false, validity_hours: 24 });
        res.assertStatus(200);
        const body = res.body() as SendBody;
        assert.isNumber(body.data.invoice_number);
        assert.equal(body.data.validity_hours, 24);
        assert.deepEqual(body.sms, { status: "skipped", reason: "not_requested" });
        assert.lengthOf(await deliveries({ type: "sales_invoice_sent" }), 0);
    });

    test("resend keeps the link and texts the typed recipient, who becomes the SMS recipient", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: PHONE } });
        const first = (await client.post(send(doc.id)).loginAs(owner).json({ sms: false })).body() as SendBody;
        const again = await client.post(send(doc.id)).loginAs(owner).json({ sms: true, phone: "۰۹۱۲۹۹۹۸۸۷۷" });
        again.assertStatus(200);
        const body = again.body() as SendBody;
        assert.equal(body.link!.url, first.link!.url);
        assert.equal((await stored(doc.id)).sms_recipient, "+989129998877");
        assert.lengthOf(mockSmsGateway.list({ phone: "09129998877" }), 1);
        const events = await db.from("sales_invoice_events").where("invoice_id", doc.id).orderBy("id").select("type");
        assert.deepEqual(
            events.map((e) => e.type),
            ["created", "sent", "resent"],
        );
        const bad = await client.post(send(doc.id)).loginAs(owner).json({ sms: true, phone: "12345" });
        bad.assertStatus(422);
        assert.equal(errorOf(bad.body()).code, "E_SALES_INVOICE_PHONE_INVALID");
    });

    test("send blockers: no buyer mobile; an expired document is renewed, not resent", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const noPhone = await createDraft(client, owner, { buyer: { first_name: "بی‌شماره" } });
        const refused = await client.post(send(noPhone.id)).loginAs(owner).json({ sms: false });
        refused.assertStatus(422);
        assert.equal(errorOf(refused.body()).code, "E_SALES_INVOICE_PHONE_REQUIRED");
        assert.equal((await stored(noPhone.id)).status, "draft");

        const doc = await createDraft(client, owner, { buyer: { phone: PHONE } });
        await client.post(send(doc.id)).loginAs(owner).json({ sms: false });
        await db
            .from("sales_invoices")
            .where("id", doc.id)
            .update({ expires_at: new Date(Date.now() - 60_000) });
        const late = await client.post(send(doc.id)).loginAs(owner).json({ sms: false });
        late.assertStatus(409);
        assert.equal(errorOf(late.body()).code, "E_SALES_INVOICE_NOT_SENDABLE");
    });

    test("five sends an hour per document, renew included, then 429", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: PHONE } });
        for (let i = 0; i < 4; i++) {
            (await client.post(send(doc.id)).loginAs(owner).json({ sms: false })).assertStatus(200);
        }
        const renew = () => client.post(`${SALES_INVOICES}/${doc.id}/renew`).loginAs(owner).json({ validity_hours: 24 });
        (await renew()).assertStatus(200);
        (await client.post(send(doc.id)).loginAs(owner).json({ sms: true })).assertStatus(429);
        (await renew()).assertStatus(429);
        assert.lengthOf(await deliveries({ type: "sales_invoice_sent" }), 0);

        const other = await createDraft(client, owner, { buyer: { phone: PHONE } });
        (await client.post(send(other.id)).loginAs(owner).json({ sms: false })).assertStatus(200);
    });

    test("no SMS route: the send still opens the document, the SMS is unavailable and the detail warns", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: PHONE } });
        const previous = env.get("SMS_DRIVER");
        env.set("SMS_DRIVER", "log");
        try {
            const res = await client.post(send(doc.id)).loginAs(owner).json({ sms: true });
            res.assertStatus(200);
            const body = res.body() as SendBody;
            assert.equal(body.data.status, "open");
            assert.deepEqual(body.sms, { status: "unavailable", reason: "no_sms_route" });
            assert.include(
                body.data.warnings.map((w) => w.code),
                "sms_unavailable",
            );
            assert.lengthOf(await deliveries({ type: "sales_invoice_sent" }), 0);
        } finally {
            env.set("SMS_DRIVER", previous ?? "mock");
        }
    });

    test("the first send writes the buyer's legal ids onto the customer unless asked not to", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, {
            buyer: { phone: PHONE, kind: "company", company_name: "شرکت نمونه", company_national_id: "10101234567" },
        });
        await client.post(send(doc.id)).loginAs(owner).json({ sms: false });
        const profile = await db.from("customer_iran_profiles").where("customer_id", doc.customer_id!).first();
        assert.equal(profile.corporate_national_id, "10101234567");
        assert.equal(profile.legal_company_name_fa, "شرکت نمونه");

        const other = await createDraft(client, owner, {
            buyer: { phone: "09127776655", kind: "person", national_code: "0012345678" },
        });
        await client.post(send(other.id)).loginAs(owner).json({ sms: false, save_buyer_profile: false });
        assert.isNull(await db.from("customer_iran_profiles").where("customer_id", other.customer_id!).first());
    });

    test("the detail previews the link SMS with its part count", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: PHONE } });
        const res = await client.get(`${SALES_INVOICES}/${doc.id}`).loginAs(owner);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const preview = dataOf<SendBody["data"]>(res.body()).sms_preview!;
        assert.isTrue(preview.exact, "a proforma already has its number");
        assert.isAtLeast(preview.parts, 1);
        assert.include(preview.text, "/i/");
    });
});

test.group("Admin sales invoices / renew, rotate, cancel", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
        await resetMessaging();
        await limiter.clear(["memory"]);
        return () => restoreMessagingDefaults();
    });

    test("renew: an expired document gets a new window with the same link; a draft is refused", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const draft = await createDraft(client, owner, { buyer: { phone: PHONE } });
        const early = await client.post(`${SALES_INVOICES}/${draft.id}/renew`).loginAs(owner).json({ validity_hours: 24 });
        early.assertStatus(409);
        assert.equal(errorOf(early.body()).code, "E_SALES_INVOICE_NOT_OPEN");

        const first = (await client.post(send(draft.id)).loginAs(owner).json({ sms: false })).body() as SendBody;
        await db
            .from("sales_invoices")
            .where("id", draft.id)
            .update({ expires_at: new Date(Date.now() - 60_000), reminder_sent_at: new Date() });
        const res = await client
            .post(`${SALES_INVOICES}/${draft.id}/renew`)
            .loginAs(owner)
            .json({ validity_hours: 72, sms: true });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body() as SendBody;
        assert.equal(body.link!.url, first.link!.url);
        assert.equal(body.data.validity_hours, 72);
        assert.isAbove(new Date(body.data.expires_at!).getTime(), Date.now() + 71 * 3_600_000);
        assert.isNull((await stored(draft.id)).reminder_sent_at);
        assert.properties(body.sms, ["delivery_id"]);
        assert.isNotNull(await db.from("admin_audit_log").where("action", "sales_invoice.renew").first());
    });

    test("rotate: a new link, the old hash is gone, nothing is texted", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: PHONE } });
        const first = (await client.post(send(doc.id)).loginAs(owner).json({ sms: false })).body() as SendBody;
        const before = Buffer.from((await stored(doc.id)).token_hash).toString("hex");
        const res = await client.post(`${SALES_INVOICES}/${doc.id}/rotate-link`).loginAs(owner);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body() as SendBody;
        assert.notEqual(body.link!.url, first.link!.url);
        const after = Buffer.from((await stored(doc.id)).token_hash).toString("hex");
        assert.notEqual(after, before);
        assert.equal(after, createHash("sha256").update(tokenOf(body.link!.url)).digest("hex"));
        assert.lengthOf(await deliveries({ type: "sales_invoice_sent" }), 0);
    });

    test("cancel: an open document is withdrawn with its reason; a draft or a cancelled one is refused", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: PHONE } });
        const draft = await client.post(`${SALES_INVOICES}/${doc.id}/cancel`).loginAs(owner).json({});
        draft.assertStatus(409);
        assert.equal(errorOf(draft.body()).code, "E_SALES_INVOICE_NOT_OPEN");

        await client.post(send(doc.id)).loginAs(owner).json({ sms: false });
        const res = await client.post(`${SALES_INVOICES}/${doc.id}/cancel`).loginAs(owner).json({ reason: " مشتری منصرف شد " });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = dataOf<SendBody["data"]>(res.body());
        assert.equal(body.status, "cancelled");
        assert.equal(body.cancel_reason, "مشتری منصرف شد");
        assert.isNull(body.sms_preview);
        const again = await client.post(`${SALES_INVOICES}/${doc.id}/cancel`).loginAs(owner).json({});
        again.assertStatus(409);
        assert.equal(errorOf(again.body()).code, "E_SALES_INVOICE_LOCKED");
    });

    test("a live payment refuses resend, renew, rotate and cancel until the attempt ends", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: PHONE } });
        await client.post(send(doc.id)).loginAs(owner).json({ sms: false });
        const before = await stored(doc.id);
        const attempt = await startPaying(doc.id);

        const writes = [
            { path: "send", body: { sms: true } },
            { path: "renew", body: { validity_hours: 24 } },
            { path: "rotate-link", body: {} },
            { path: "cancel", body: {} },
        ];
        for (const { path, body } of writes) {
            const res = await client.post(`${SALES_INVOICES}/${doc.id}/${path}`).loginAs(owner).json(body);
            res.assertStatus(409);
            assert.equal(errorOf(res.body()).code, "E_SALES_INVOICE_PAYMENT_IN_PROGRESS", path);
        }
        const after = await stored(doc.id);
        assert.equal(after.status, "open");
        assert.deepEqual(after.token_hash, before.token_hash);
        assert.deepEqual(after.expires_at, before.expires_at);
        assert.lengthOf(await deliveries({ type: "sales_invoice_sent" }), 0);

        attempt.status = PaymentAttemptStatus.Failed;
        await attempt.save();
        (await client.post(`${SALES_INVOICES}/${doc.id}/cancel`).loginAs(owner).json({})).assertStatus(200);
    });

    test("401 on every write without a session", async ({ client }) => {
        for (const path of ["renew", "rotate-link", "cancel"]) {
            (await client.post(`${SALES_INVOICES}/1/${path}`).json({ validity_hours: 24 })).assertStatus(401);
        }
    });
});
