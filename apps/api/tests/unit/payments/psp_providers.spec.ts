import { test } from "@japa/runner";

import { createPaymentAdapterRegistry } from "#services/payment_adapter_registry";
import { ZarinpalProvider } from "#services/payments/providers/zarinpal_provider";
import { AmountNotRepresentableError, providerAmountToRial, rialToProviderAmount } from "#services/payments/psp_amount";
import { redactSecrets } from "#services/payments/psp_http";
import type { PspHttpClient } from "#services/payments/psp_http";
import type { PspCallContext } from "#services/payments/psp_provider";
import { shouldMountMockPsp } from "#start/routes/mock_psp";

/** Records calls and answers from a queue — enough to pin the ZarinPal wire mapping without a network. */
function fakeHttp(responses: Array<{ status: number; body: unknown }>) {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const http: PspHttpClient = {
        async postJson(url, body) {
            calls.push({ url, body });
            return responses.shift() ?? { status: 500, body: null };
        },
    };
    return { http, calls };
}

function ctx(http: PspHttpClient, settings: Record<string, unknown> = {}): PspCallContext {
    return { http, settings: { merchant_id: "11111111-2222-4333-8444-555555555555", ...settings } };
}

test.group("Payment provider contract — production guard", () => {
    test("the mock provider and mock routes never exist in production", ({ assert }) => {
        assert.isFalse(createPaymentAdapterRegistry({ includeDevOnly: false }).has("mock"));
        assert.isTrue(createPaymentAdapterRegistry({ includeDevOnly: true }).has("mock"));
        assert.isFalse(shouldMountMockPsp({ inProduction: true }));
        assert.isTrue(shouldMountMockPsp({ inProduction: false }));
    });

    test("only sandbox-verified PSPs are live; the rest stay stubs", ({ assert }) => {
        const registry = createPaymentAdapterRegistry({ includeDevOnly: true });
        for (const code of ["zarinpal", "zibal"]) assert.equal(registry.implementationStatus(code), "live");
        for (const code of ["idpay", "nextpay", "payir"]) assert.equal(registry.implementationStatus(code), "stub");
        assert.equal(registry.implementationStatus("mock"), "live");
        assert.equal(registry.implementationStatus("cod"), "live");
        assert.equal(registry.implementationStatus("nope"), "stub");
    });
});

test.group("Payment amounts", () => {
    test("rial ↔ toman conversion is exact or refuses", ({ assert }) => {
        assert.equal(rialToProviderAmount(1_250_000, "rial"), 1_250_000);
        assert.equal(rialToProviderAmount(1_250_000, "toman"), 125_000);
        assert.equal(providerAmountToRial(125_000, "toman"), 1_250_000);
        assert.throws(() => rialToProviderAmount(1_250_005, "toman"), AmountNotRepresentableError as never);
        assert.throws(() => rialToProviderAmount(-1, "rial"), AmountNotRepresentableError as never);
    });

    test("redaction strips merchant ids, keys and card hashes at any depth", ({ assert }) => {
        assert.deepEqual(redactSecrets({ merchant_id: "x", data: { card_hash: "h", ref_id: 1 }, list: [{ api_key: "k" }] }), {
            merchant_id: "[redacted]",
            data: { card_hash: "[redacted]", ref_id: 1 },
            list: [{ api_key: "[redacted]" }],
        });
    });
});

test.group("ZarinpalProvider wire mapping (v4)", () => {
    const provider = new ZarinpalProvider();

    test("createPayment posts request.json and builds the StartPay URL on the configured host", async ({ assert }) => {
        const { http, calls } = fakeHttp([
            { status: 200, body: { data: { code: 100, authority: "A0000000000000000000000000000000001" }, errors: [] } },
        ]);
        const result = await provider.createPayment(
            {
                amount: 125_000,
                amountUnit: "toman",
                callbackUrl: "https://shop.test/cb",
                orderRef: "1001",
                attemptRef: "9",
                description: "d",
                shopName: "S",
                email: "a@b.c",
            },
            ctx(http, { sandbox: true }),
        );
        assert.deepEqual(result, {
            ok: true,
            authority: "A0000000000000000000000000000000001",
            redirectUrl: "https://sandbox.zarinpal.com/pg/StartPay/A0000000000000000000000000000000001",
            raw: { data: { code: 100, authority: "A0000000000000000000000000000000001" }, errors: [] },
        });
        assert.equal(calls[0].url, "https://sandbox.zarinpal.com/pg/v4/payment/request.json");
        assert.include(calls[0].body, { amount: 125_000, currency: "IRT", callback_url: "https://shop.test/cb" });
        assert.deepEqual(calls[0].body.metadata, { order_id: "1001", email: "a@b.c" });
    });

    test("createPayment maps an error envelope to a rejection", async ({ assert }) => {
        const { http } = fakeHttp([{ status: 422, body: { data: [], errors: { code: -9, message: "invalid" } } }]);
        const result = await provider.createPayment(
            {
                amount: 1,
                amountUnit: "rial",
                callbackUrl: "https://x/cb",
                orderRef: "1",
                attemptRef: "1",
                description: "d",
                shopName: "",
            },
            ctx(http, { api_base_url: "https://psp.example/pg/" }),
        );
        assert.deepInclude(result, { ok: false, code: "psp_-9", message: "invalid" });
    });

    test("verify codes map onto engine statuses with receipt fields")
        .with([
            {
                body: { data: { code: 100, ref_id: 77, card_pan: "502229******5995", card_hash: "H", fee: 10 }, errors: [] },
                status: "paid",
            },
            { body: { data: { code: 101, ref_id: 77, card_pan: "502229******5995" }, errors: [] }, status: "already_verified" },
            { body: { data: [], errors: { code: -50, message: "amount" } }, status: "amount_mismatch" },
            { body: { data: [], errors: { code: -51, message: "not paid" } }, status: "failed" },
            { body: { data: [], errors: { code: -54, message: "invalid authority" } }, status: "not_found" },
            { body: { data: [], errors: { code: -12, message: "too many" } }, status: "error" },
        ])
        .run(async ({ assert }, row) => {
            const { http, calls } = fakeHttp([{ status: 200, body: row.body }]);
            const result = await provider.verifyPayment({ authority: "A1", amount: 1000, amountUnit: "rial" }, ctx(http));
            assert.equal(result.status, row.status);
            assert.equal(calls[0].url, "https://payment.zarinpal.com/pg/v4/payment/verify.json");
            assert.deepEqual(calls[0].body, {
                merchant_id: "11111111-2222-4333-8444-555555555555",
                amount: 1000,
                authority: "A1",
            });
            if (row.status === "paid") {
                assert.include(result, { referenceId: "77", cardPanMasked: "502229******5995", cardHash: "H", fee: 10 });
            }
        });

    test("callback parsing reads Authority + Status from GET or POST", ({ assert }) => {
        assert.deepInclude(provider.parseCallback({ method: "GET", query: { Authority: "A1", Status: "OK" }, body: {} }, {}), {
            authority: "A1",
            status: "ok",
        });
        assert.deepInclude(provider.parseCallback({ method: "POST", query: {}, body: { Authority: "A2", Status: "NOK" } }, {}), {
            authority: "A2",
            status: "failed",
        });
        assert.equal(provider.parseCallback({ method: "GET", query: {}, body: {} }, {}).authority, null);
    });

    test("inquiry statuses map to reconcile triage", async ({ assert }) => {
        for (const [psp, mapped] of [
            ["VERIFIED", "verified"],
            ["PAID", "paid"],
            ["IN_BANK", "pending"],
            ["FAILED", "failed"],
            ["REVERSED", "reversed"],
        ]) {
            const { http } = fakeHttp([{ status: 200, body: { data: { code: 100, status: psp }, errors: [] } }]);
            assert.equal((await provider.inquire({ authority: "A1" }, ctx(http))).status, mapped);
        }
    });
});
