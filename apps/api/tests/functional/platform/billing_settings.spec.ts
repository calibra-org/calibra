import { test } from "@japa/runner";

import { admin, operatorToken, resetPlatformFixtures } from "#tests/helpers/platform";

/** Billing settings (M3): the singleton's defaults, partial updates and every validation code. */
test.group("Platform billing settings", (group) => {
    group.each.setup(() => resetPlatformFixtures());
    group.teardown(() => resetPlatformFixtures());

    test("rejects anonymous reads and writes (401)", async ({ client }) => {
        (await client.get("/api/v1/platform/billing/settings")).assertStatus(401);
        (await client.patch("/api/v1/platform/billing/settings").json({ grace_days: 3 })).assertStatus(401);
    });

    test("GET returns the documented defaults", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client.get("/api/v1/platform/billing/settings").header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.timezone, "Asia/Tehran");
        assert.equal(data.invoice_prefix, "CAL");
        assert.equal(data.next_invoice_seq, 1001);
        assert.equal(data.grace_days, 7);
        assert.equal(data.suspension_threshold_days, 14);
        assert.deepEqual(data.reminder_offsets, [-3, 0, 3, 7, 14]);
        assert.equal(data.tax_rate_bp, 0);
    });

    test("PATCH normalizes bank details, sorts offsets and audits", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client
            .patch("/api/v1/platform/billing/settings")
            .header("Authorization", `Bearer ${pat}`)
            .json({
                invoice_prefix: "inv",
                next_invoice_seq: 2000,
                reminder_offsets: [7, -3, 0],
                bank_card_number: "6037-9912-3456-7890",
                bank_iban: "ir12 0170 0000 0012 3456 7890 12",
                seller_legal_name: "Calibra",
                reply_to_email: "billing@calibra.dev",
            });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.invoice_prefix, "INV");
        assert.equal(data.next_invoice_seq, 2000);
        assert.deepEqual(data.reminder_offsets, [-3, 0, 7]);
        assert.equal(data.bank_card_number, "6037991234567890");
        assert.equal(data.bank_iban, "IR120170000000123456789012");
        const audit = await admin().from("platform_audit_log").where("action", "billing_settings.update");
        assert.lengthOf(audit, 1);
    });

    test("validation codes: sequence decrease, threshold below grace, duplicate offsets, bad IBAN", async ({
        client,
        assert,
    }) => {
        const pat = await operatorToken(client);
        const patch = (body: Record<string, unknown>) =>
            client.patch("/api/v1/platform/billing/settings").header("Authorization", `Bearer ${pat}`).json(body);

        const seq = await patch({ next_invoice_seq: 10 });
        seq.assertStatus(422);
        assert.equal(seq.body().errors[0].code, "E_SEQ_DECREASE");
        assert.equal(seq.body().errors[0].field, "next_invoice_seq");

        const threshold = await patch({ grace_days: 10, suspension_threshold_days: 5 });
        threshold.assertStatus(422);
        assert.equal(threshold.body().errors[0].code, "E_THRESHOLD_BELOW_GRACE");

        const dup = await patch({ reminder_offsets: [0, 0, 3] });
        dup.assertStatus(422);
        assert.equal(dup.body().errors[0].code, "E_DUPLICATE_OFFSET");

        (await patch({ bank_iban: "DE12345" })).assertStatus(422);
        (await patch({ reminder_offsets: [-31] })).assertStatus(422);
        (await patch({ tax_rate_bp: 5000 })).assertStatus(422);
    });

    test("localizes platform error messages from Accept-Language", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const en = await client
            .patch("/api/v1/platform/billing/settings")
            .header("Authorization", `Bearer ${pat}`)
            .header("Accept-Language", "en")
            .json({ next_invoice_seq: 1 });
        assert.equal(en.body().errors[0].message, "The next invoice number can only increase.");
        const fa = await client
            .patch("/api/v1/platform/billing/settings")
            .header("Authorization", `Bearer ${pat}`)
            .header("Accept-Language", "fa")
            .json({ next_invoice_seq: 1 });
        assert.equal(fa.body().errors[0].message, "شمارهٔ صورتحساب بعدی فقط می‌تواند افزایش یابد.");
    });
});
