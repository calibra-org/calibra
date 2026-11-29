import { test } from "@japa/runner";

import PaymentGateway from "#models/payment_gateway";
import { resetWithFoundation } from "#tests/helpers/cart";

interface MethodRow {
    id: number;
    code: string;
    name: string;
    kind: "redirect" | "offline";
    test_mode: boolean;
    instructions: { iban: string | null; account_name: string | null; bank_name: string | null; notes: string | null } | null;
}

test.group("GET /api/v1/storefront/payment-methods", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
        await PaymentGateway.query().whereIn("code", ["cod", "bank_transfer"]).update({ enabled: true });
        await PaymentGateway.query().whereNotIn("code", ["cod", "bank_transfer"]).update({ enabled: false });
    });

    test("lists only enabled, implemented gateways in the shop's order", async ({ client, assert }) => {
        const response = await client.get("/api/v1/storefront/payment-methods").header("Accept-Language", "en");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const rows = response.body().data as MethodRow[];
        assert.deepEqual(
            rows.map((row) => row.code),
            ["cod", "bank_transfer"],
        );
        assert.equal(rows[0]!.name, "Cash on delivery");
        assert.equal(rows[0]!.kind, "offline");
        assert.isNull(rows[0]!.instructions);
    });

    test("names follow Accept-Language", async ({ client, assert }) => {
        const response = await client.get("/api/v1/storefront/payment-methods").header("Accept-Language", "fa");
        const cod = (response.body().data as MethodRow[]).find((row) => row.code === "cod");
        assert.equal(cod?.name, "پرداخت در محل");
    });

    test("a disabled gateway disappears", async ({ client, assert }) => {
        await PaymentGateway.query().where("code", "cod").update({ enabled: false });
        const response = await client.get("/api/v1/storefront/payment-methods");
        assert.deepEqual(
            (response.body().data as MethodRow[]).map((row) => row.code),
            ["bank_transfer"],
        );
    });

    test("stub providers never show even when switched on", async ({ client, assert }) => {
        await PaymentGateway.query().where("code", "idpay").update({ enabled: true });
        const response = await client.get("/api/v1/storefront/payment-methods");
        assert.notInclude(
            (response.body().data as MethodRow[]).map((row) => row.code),
            "idpay",
        );
    });

    test("bank transfer exposes only the public payee details, never other settings", async ({ client, assert }) => {
        const gateway = await PaymentGateway.findByOrFail("code", "bank_transfer");
        gateway.settings = { iban: " IR120000000000000000000001 ", account_name: "Aurora", secret: "hidden" };
        await gateway.save();
        const response = await client.get("/api/v1/storefront/payment-methods");
        response.assertAgainstApiSpec();
        const bank = (response.body().data as MethodRow[]).find((row) => row.code === "bank_transfer");
        assert.deepEqual(bank?.instructions, {
            iban: "IR120000000000000000000001",
            account_name: "Aurora",
            bank_name: null,
            notes: null,
        });
        assert.notInclude(JSON.stringify(response.body()), "hidden");
    });
});

test.group("GET /api/v1/storefront/regions", (group) => {
    group.each.setup(async () => resetWithFoundation());

    test("lists Iran's provinces with localized names by default", async ({ client, assert }) => {
        const response = await client.get("/api/v1/storefront/regions").header("Accept-Language", "en");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const rows = response.body().data as { id: number; country_code: string; code: string; name: string }[];
        assert.isAtLeast(rows.length, 31);
        assert.isTrue(rows.every((row) => row.country_code === "IR"));
        const tehran = rows.find((row) => row.code === "IR-24");
        assert.equal(tehran?.name, "Tehran");
    });

    test("Persian names under Accept-Language: fa", async ({ client, assert }) => {
        const response = await client.get("/api/v1/storefront/regions?country=ir").header("Accept-Language", "fa");
        const tehran = (response.body().data as { code: string; name: string }[]).find((row) => row.code === "IR-24");
        assert.equal(tehran?.name, "تهران");
    });

    test("an unknown country returns an empty list", async ({ client, assert }) => {
        const response = await client.get("/api/v1/storefront/regions?country=ZZ");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.lengthOf(response.body().data, 0);
    });
});
