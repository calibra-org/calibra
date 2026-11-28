import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { deriveInvoiceState } from "#services/platform/billing_state_service";
import { computeTotals, InvoiceService } from "#services/platform/invoice_service";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

function admin() {
    return db.connection("postgres_admin");
}

test.group("InvoiceService totals", () => {
    test("subtotal / discount / tax / total", ({ assert }) => {
        const t = computeTotals(
            [
                { kind: "plan", description: "Plan", quantity: 1, unit_amount: 15_000_000 },
                { kind: "custom", description: "Extra", quantity: 3, unit_amount: 1_000_000 },
                { kind: "discount", description: "Promo", quantity: 1, unit_amount: 2_000_000 },
            ],
            900,
        );
        assert.equal(t.subtotal, 18_000_000);
        assert.equal(t.discountTotal, 2_000_000);
        assert.equal(t.taxTotal, 1_440_000);
        assert.equal(t.total, 17_440_000);
        assert.equal(t.lines[2].line_total, -2_000_000);
    });

    test("no tax line at 0 bp, rounding to the nearest Rial", ({ assert }) => {
        assert.equal(computeTotals([{ kind: "custom", description: "x", quantity: 1, unit_amount: 999 }], 0).taxTotal, 0);
        assert.equal(computeTotals([{ kind: "custom", description: "x", quantity: 1, unit_amount: 15 }], 1000).taxTotal, 2);
    });

    test("a discount larger than the subtotal floors the total at 0", ({ assert }) => {
        const t = computeTotals(
            [
                { kind: "custom", description: "x", quantity: 1, unit_amount: 100 },
                { kind: "discount", description: "y", quantity: 1, unit_amount: 500 },
            ],
            0,
        );
        assert.equal(t.total, 0);
    });

    test("derived state boundaries (grace 7, threshold 14)", ({ assert }) => {
        const settings = { graceDays: 7, suspensionThresholdDays: 14 };
        const at = (due: string) => deriveInvoiceState({ status: "open", due_at: due }, "2026-03-20", settings).state;
        assert.equal(at("2026-03-20"), "open");
        assert.equal(at("2026-03-19"), "in_grace");
        assert.equal(at("2026-03-13"), "in_grace");
        assert.equal(at("2026-03-12"), "overdue");
        assert.equal(at("2026-03-07"), "overdue");
        assert.equal(at("2026-03-06"), "flagged");
        assert.equal(deriveInvoiceState({ status: "paid", due_at: "2026-01-01" }, "2026-03-20", settings).state, "paid");
    });
});

test.group("InvoiceService numbering", (group) => {
    group.each.setup(async () => {
        await admin().from("invoices").delete();
        await admin().from("billing_settings").delete();
    });
    group.teardown(async () => {
        await admin().from("invoices").delete();
    });

    test("parallel issues get distinct, gapless sequential numbers", async ({ assert }) => {
        const ids: number[] = [];
        for (let i = 0; i < 6; i += 1) {
            const rows = await admin()
                .table("invoices")
                .insert({ tenant_id: TEST_TENANT_ID, kind: "manual", status: "draft", subtotal: 100, total: 100 })
                .returning(["id"]);
            ids.push(Number(rows[0].id));
        }
        const service = new InvoiceService();
        const numbers = await Promise.all(ids.map((id) => admin().transaction((trx) => service.issueInTrx(trx, id))));
        assert.sameMembers(numbers, ["CAL-001001", "CAL-001002", "CAL-001003", "CAL-001004", "CAL-001005", "CAL-001006"]);
        const settings = await admin().from("billing_settings").where("id", 1).first();
        assert.equal(Number(settings.next_invoice_seq), 1007);
    });
});
