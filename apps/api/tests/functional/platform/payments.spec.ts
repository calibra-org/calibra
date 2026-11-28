import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { addDays, billingToday } from "#services/platform/billing_dates";
import { admin, freePlanKey, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * Payments (M4): partial → paid, reversal reopening, every validation code, duplicate references
 * with the override, the `suggest_restore` truth table, and the ledger.
 */
const today = () => billingToday("Asia/Tehran");
const LINES = [{ kind: "custom", description: "Service", quantity: 1, unit_amount: 10_000_000 }];

function api(client: ApiClient, pat: string, method: "get" | "post", path: string) {
    return client[method](`/api/v1/platform/${path}`).header("Authorization", `Bearer ${pat}`);
}

async function openInvoice(client: ApiClient, pat: string, tenantId: number) {
    const res = await api(client, pat, "post", "invoices").json({
        tenant_id: tenantId,
        kind: "manual",
        lines: LINES,
        issue: true,
    });
    return res.body().data as { id: number; number: string };
}

const pay = (extra: Record<string, unknown> = {}) => ({
    amount: 4_000_000,
    method: "card_to_card",
    reference: `REF-${Math.random().toString(36).slice(2, 10)}`,
    paid_on: today(),
    ...extra,
});

test.group("Platform payments", (group) => {
    group.each.setup(() => resetPlatformFixtures());
    group.teardown(() => resetPlatformFixtures());

    test("payment endpoints reject anonymous requests (401)", async ({ client }) => {
        (await client.post("/api/v1/platform/invoices/1/payments").json(pay())).assertStatus(401);
        (await client.post("/api/v1/platform/payments/1/reverse").json({ reason: "nope" })).assertStatus(401);
        (await client.get("/api/v1/platform/payments")).assertStatus(401);
    });

    test("partial then full payment marks the invoice paid; reversal reopens it", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
        const inv = await openInvoice(client, pat, shop.id);

        const first = await api(client, pat, "post", `invoices/${inv.id}/payments`).json(pay());
        first.assertStatus(201);
        first.assertAgainstApiSpec();
        assert.equal(first.body().data.invoice.status, "open");
        assert.equal(first.body().data.invoice.amount_due, 6_000_000);
        assert.isFalse(first.body().data.suggest_restore);

        const second = await api(client, pat, "post", `invoices/${inv.id}/payments`).json(
            pay({ amount: 6_000_000, method: "cash", reference: null }),
        );
        second.assertStatus(201);
        assert.equal(second.body().data.invoice.status, "paid");
        assert.isString(second.body().data.invoice.paid_at);
        assert.lengthOf(second.body().data.invoice.payments, 2);
        let tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.equal(Number(tenant.billing_balance_due), 0);

        const closed = await api(client, pat, "post", `invoices/${inv.id}/payments`).json(pay({ amount: 1 }));
        closed.assertStatus(409);
        assert.equal(closed.body().errors[0].code, "E_INVOICE_NOT_OPEN");

        const reversed = await api(client, pat, "post", `payments/${second.body().data.payment.id}/reverse`).json({
            reason: "Bounced",
        });
        reversed.assertStatus(200);
        reversed.assertAgainstApiSpec();
        assert.equal(reversed.body().data.status, "reversed");
        const reopened = (await api(client, pat, "get", `invoices/${inv.id}`)).body().data;
        assert.equal(reopened.status, "open");
        assert.equal(reopened.amount_due, 6_000_000);
        tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.equal(Number(tenant.billing_balance_due), 6_000_000);

        const twice = await api(client, pat, "post", `payments/${second.body().data.payment.id}/reverse`).json({
            reason: "Again",
        });
        twice.assertStatus(409);
        assert.equal(twice.body().errors[0].code, "E_ALREADY_REVERSED");

        const voidBlocked = await api(client, pat, "post", `invoices/${inv.id}/void`).json({ reason: "Try" });
        voidBlocked.assertStatus(409);
        assert.equal(voidBlocked.body().errors[0].code, "E_INVOICE_HAS_PAYMENTS");
    });

    test("validation: amount over due, missing reference, future date, gateway method", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
        const inv = await openInvoice(client, pat, shop.id);
        const post = (body: Record<string, unknown>) => api(client, pat, "post", `invoices/${inv.id}/payments`).json(body);

        const over = await post(pay({ amount: 10_000_001 }));
        over.assertStatus(422);
        assert.equal(over.body().errors[0].code, "E_AMOUNT_EXCEEDS_DUE");
        const noRef = await post(pay({ method: "bank_transfer", reference: "  " }));
        noRef.assertStatus(422);
        assert.equal(noRef.body().errors[0].code, "E_REFERENCE_REQUIRED");
        assert.equal(noRef.body().errors[0].field, "reference");
        const future = await post(pay({ paid_on: addDays(today(), 1) }));
        future.assertStatus(422);
        assert.equal(future.body().errors[0].code, "E_PAID_ON_FUTURE");
        (await post(pay({ method: "gateway" }))).assertStatus(422);
        (await post(pay({ amount: 0 }))).assertStatus(422);
    });

    test("duplicate reference is 409 with meta unless explicitly allowed", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
        const a = await openInvoice(client, pat, shop.id);
        const b = await openInvoice(client, pat, shop.id);
        const first = await api(client, pat, "post", `invoices/${a.id}/payments`).json(pay({ reference: "TRK-1" }));
        first.assertStatus(201);
        const dup = await api(client, pat, "post", `invoices/${b.id}/payments`).json(pay({ reference: "TRK-1" }));
        dup.assertStatus(409);
        assert.equal(dup.body().errors[0].code, "E_DUPLICATE_REFERENCE");
        assert.equal(dup.body().errors[0].payment_id, first.body().data.payment.id);
        assert.equal(dup.body().errors[0].invoice_number, a.number);
        const otherMethod = await api(client, pat, "post", `invoices/${b.id}/payments`).json(
            pay({ reference: "TRK-1", method: "bank_transfer" }),
        );
        otherMethod.assertStatus(201);
        const forced = await api(client, pat, "post", `invoices/${b.id}/payments`).json(
            pay({ reference: "TRK-1", allow_duplicate_reference: true }),
        );
        forced.assertStatus(201);
    });

    test("suggest_restore: only suspended for non-payment with nothing owed", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const cases: Array<{ suspend: string | null; partial: boolean; expected: boolean }> = [
            { suspend: "non_payment", partial: false, expected: true },
            { suspend: "non_payment", partial: true, expected: false },
            { suspend: "abuse", partial: false, expected: false },
            { suspend: null, partial: false, expected: false },
        ];
        for (const row of cases) {
            const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
            const inv = await openInvoice(client, pat, shop.id);
            if (row.suspend) {
                (
                    await api(client, pat, "post", `tenants/${shop.id}/suspend`).json({
                        reason_code: row.suspend,
                        reason: "Unpaid invoice",
                    })
                ).assertStatus(200);
            }
            const res = await api(client, pat, "post", `invoices/${inv.id}/payments`).json(
                pay({ amount: row.partial ? 5_000_000 : 10_000_000 }),
            );
            res.assertStatus(201);
            assert.equal(res.body().data.suggest_restore, row.expected, JSON.stringify(row));
        }
    });

    test("ledger lists payments with search by reference and invoice number", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { plan_key: await freePlanKey(), send_invite: false });
        const inv = await openInvoice(client, pat, shop.id);
        await api(client, pat, "post", `invoices/${inv.id}/payments`).json(pay({ reference: "LEDGER-42" }));
        await api(client, pat, "post", `invoices/${inv.id}/payments`).json(
            pay({ method: "cash", reference: null, amount: 1_000_000 }),
        );

        const all = await api(client, pat, "get", "payments");
        all.assertStatus(200);
        all.assertAgainstApiSpec();
        assert.lengthOf(all.body().data, 2);
        const byRef = await api(client, pat, "get", "payments?q=LEDGER-42");
        assert.lengthOf(byRef.body().data, 1);
        assert.equal(byRef.body().data[0].invoice.number, inv.number);
        assert.equal(byRef.body().data[0].recorded_by.name, "Ops");
        const byNumber = await api(client, pat, "get", `payments?q=${inv.number}`);
        assert.lengthOf(byNumber.body().data, 2);
        const cash = await api(client, pat, "get", "payments?filter[]=method:eq:cash");
        assert.lengthOf(cash.body().data, 1);
    });
});
