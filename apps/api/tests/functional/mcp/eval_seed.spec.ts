import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { buildEvalShop, deleteEvalShop } from "#database/seed_modules/eval/eval_shop";
import { evaluateExpectations } from "#database/seed_modules/eval/expectations";
import { PLANTED } from "#database/seed_modules/eval/fixtures";
import { bootstrapRoles } from "#services/db_roles";

const SLUG = "eval-write-9";

/**
 * The eval shop's planted sales invoices (`docs/mcp.md` §8.1): the small write shop builds, and the
 * expectations the sales-invoice tasks use resolve on it (the model run needs both, and CI has no
 * other check that the seed still fits the tables).
 */
test.group("mcp eval seed / sales invoices", (group) => {
    /** The expectations read as `raayti_app`; the role exists only once some spec has created it. */
    group.setup(async () => {
        await bootstrapRoles(db.connection(), {
            appUser: "raayti_app",
            appPassword: "raayti_app",
            adminUser: "raayti_admin",
            adminPassword: "raayti_admin",
        });
    });

    group.each.teardown(async () => {
        await db.connection("postgres_admin").transaction(async (trx) => {
            await deleteEvalShop(trx, SLUG);
        });
    });

    test("plants one proforma per state, and the expectations read them", async ({ assert }) => {
        const shop = await buildEvalShop({ slug: SLUG, kind: "write", seed: 7_009, secret: "s".repeat(40) });
        assert.equal(shop.summary.salesInvoices, 3);

        const { open, draft, expired } = PLANTED.salesInvoices;
        /** 41,900,000 (the headphone on sale) + 2,500,000, plus 10% tax: `evals/lib/fixtures.ts` states the same total. */
        const openTotal = 48_840_000;
        const { customer, customerPlus98 } = PLANTED;
        const ask = (id: string, params: Record<string, unknown>) => ({ id, kind: "salesInvoices", params });
        const results = await evaluateExpectations(SLUG, [
            ask("open", { state: "open", select: "totals" }),
            ask("open.rows", { phone: customer.phone, select: "rowNames" }),
            ask("draft.rows", { phone: customerPlus98.localPhone, state: "draft", select: "rowNames" }),
            ask("draft.subtotal", { state: "draft", select: "subtotals" }),
            ask("states", { select: "states" }),
            ask("expired.rows", { state: "expired", select: "rowNames" }),
            ask("ai", { createdVia: "mcp", select: "states" }),
        ]);
        assert.deepEqual(
            results.map(({ id, value, error }) => [id, error ?? value]),
            [
                ["open", [openTotal]],
                ["open.rows", [PLANTED.headphone.name, open.serviceRow]],
                ["draft.rows", [draft.row]],
                ["draft.subtotal", [draft.quantity * draft.price]],
                ["states", ["open", "draft", "expired"]],
                ["expired.rows", [expired.row]],
                ["ai", []],
            ],
        );
    }).timeout(60_000);
});
