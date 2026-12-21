import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { createShopper } from "#tests/helpers/account";
import { createMember } from "#tests/helpers/members";
import { resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";
import { createDraft, dataOf, errorOf, resetSalesInvoices, SALES_INVOICES } from "#tests/helpers/sales_invoices";

/**
 * `GET /admin/sales-invoices/{id}/link` (`docs/invoices.md` §5.1, §9.2): the payable link and the share
 * texts again. 404 before the first send, 409 when the stored link no longer decrypts.
 */

interface LinkBody {
    url: string;
    expires_at: string | null;
    share: {
        message: string;
        sms: { text: string; encoding: string; characters: number; parts: number };
        whatsapp_url: string;
        telegram_url: string;
    };
}

const link = (id: number) => `${SALES_INVOICES}/${id}/link`;

test.group("Admin sales invoices / link", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
        await resetMessaging();
        return () => restoreMessagingDefaults();
    });

    test("401 without a session or with a shopper token", async ({ client }) => {
        (await client.get(link(1))).assertStatus(401);
        const { user } = await createShopper();
        (await client.get(link(1)).loginAs(user)).assertStatus(401);
    });

    test("404 before the first send; afterwards the link and its share texts", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff", email: "staff@invoices.test" });
        const doc = await createDraft(client, staff, { buyer: { phone: "09121234567", first_name: "مریم" } });
        const before = await client.get(link(doc.id)).loginAs(staff);
        before.assertStatus(404);
        assert.equal(errorOf(before.body()).code, "E_SALES_INVOICE_NOT_FOUND");

        const sent = await client.post(`${SALES_INVOICES}/${doc.id}/send`).loginAs(staff).json({ sms: false });
        const sentUrl = (sent.body() as { link: { url: string } }).link.url;
        const res = await client.get(link(doc.id)).loginAs(staff);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = dataOf<LinkBody>(res.body());
        assert.equal(body.url, sentUrl);
        assert.isNotNull(body.expires_at);
        assert.isTrue(body.share.message.startsWith("سلام مریم عزیز"));
        assert.include(body.share.message, body.url);
        assert.equal(body.share.sms.encoding, "ucs2");
        assert.include(body.share.sms.text, body.url);
        assert.isAtLeast(body.share.sms.parts, 1);
        assert.isTrue(body.share.whatsapp_url.startsWith("https://wa.me/989121234567?text="));
        assert.isTrue(body.share.telegram_url.startsWith("https://t.me/share/url?url="));
    });

    test("409 when the stored link can no longer be decrypted", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: "09121234567" } });
        await client.post(`${SALES_INVOICES}/${doc.id}/send`).loginAs(owner).json({ sms: false });
        await db.from("sales_invoices").where("id", doc.id).update({ token_ciphertext: "not-a-ciphertext" });
        const res = await client.get(link(doc.id)).loginAs(owner);
        res.assertStatus(409);
        assert.equal(errorOf(res.body()).code, "E_SALES_INVOICE_LINK_UNAVAILABLE");

        const resend = await client.post(`${SALES_INVOICES}/${doc.id}/send`).loginAs(owner).json({ sms: true });
        resend.assertStatus(409);
        const quiet = await client.post(`${SALES_INVOICES}/${doc.id}/send`).loginAs(owner).json({ sms: false });
        quiet.assertStatus(200);
        assert.isNull((quiet.body() as { link: unknown }).link);
    });
});
