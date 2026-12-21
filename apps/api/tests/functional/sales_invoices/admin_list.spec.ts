import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { createMember } from "#tests/helpers/members";
import { createDraft, markOpen, resetSalesInvoices, SALES_INVOICES } from "#tests/helpers/sales_invoices";

/** Persian digits of a number («۱۰۰۱»). */
function persian(value: number): string {
    return String(value).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!);
}

/**
 * The «فاکتورها» list and its tab counts (`docs/invoices.md` §5.1, §6.2): tabs combine the status and
 * the expiry, `q` finds a number (Persian digits too), the buyer's name or phone digits, the TableView
 * filters and the `number` sort.
 */
test.group("Admin sales invoices / list", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
    });

    test("tabs, counts, search and sort", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const draft = await createDraft(client, owner, { buyer: { first_name: "مریم", last_name: "احمدی" } });
        const open = await createDraft(client, owner, { buyer: { phone: "09121234567", first_name: "علی", last_name: "رضایی" } });
        await markOpen(open.id);
        const expired = await createDraft(client, owner, { kind: "invoice", buyer: { phone: "09351112233", first_name: "رضا" } });
        await markOpen(expired.id);
        await db
            .from("sales_invoices")
            .where("id", expired.id)
            .update({ expires_at: DateTime.utc().minus({ hours: 1 }).toSQL() });

        const all = await client.get(SALES_INVOICES).loginAs(owner);
        all.assertStatus(200);
        all.assertAgainstApiSpec();
        assert.equal(all.body().meta.total, 3);
        assert.deepEqual(
            all.body().data.map((row: { id: number }) => row.id),
            [expired.id, open.id, draft.id],
        );

        const tab = async (name: string) =>
            (await client.get(SALES_INVOICES).qs({ tab: name }).loginAs(owner)).body().data.map((row: { id: number }) => row.id);
        assert.deepEqual(await tab("draft"), [draft.id]);
        assert.deepEqual(await tab("open"), [open.id]);
        assert.deepEqual(await tab("expired"), [expired.id]);
        assert.deepEqual(await tab("paid"), []);

        const rows = (await client.get(SALES_INVOICES).qs({ tab: "expired" }).loginAs(owner)).body().data;
        assert.equal(rows[0].state, "expired");
        assert.deepEqual(rows[0].buyer, { first_name: "رضا", last_name: null, phone: "+989351112233" });

        const counts = await client.get(`${SALES_INVOICES}/counts`).loginAs(owner);
        counts.assertStatus(200);
        counts.assertAgainstApiSpec();
        assert.deepEqual(counts.body().data, { all: 3, draft: 1, open: 1, expired: 1, paid: 0, cancelled: 0 });

        const search = async (q: string) =>
            (await client.get(SALES_INVOICES).qs({ q }).loginAs(owner)).body().data.map((row: { id: number }) => row.id);
        assert.deepEqual(await search(persian(open.proforma_number!)), [open.id]);
        assert.deepEqual(await search("0912 123"), [open.id]);
        assert.deepEqual(await search("مریم احمدی"), [draft.id]);
        assert.deepEqual(await search("ناشناس"), []);
        const searchedCounts = await client.get(`${SALES_INVOICES}/counts`).qs({ q: "علی" }).loginAs(owner);
        assert.equal(searchedCounts.body().data.all, 1);

        const kind = await client.get(SALES_INVOICES).qs({ "filter[]": "kind:eq:invoice" }).loginAs(owner);
        assert.deepEqual(
            kind.body().data.map((row: { id: number }) => row.id),
            [expired.id],
        );
        const byNumber = await client.get(SALES_INVOICES).qs({ "sort[]": "number:asc", tab: "all" }).loginAs(owner);
        byNumber.assertStatus(200);
        assert.deepEqual(
            byNumber.body().data.map((row: { id: number }) => row.id),
            [draft.id, open.id, expired.id],
        );

        (await client.get(SALES_INVOICES).qs({ tab: "nope" }).loginAs(owner)).assertStatus(422);
    });
});
