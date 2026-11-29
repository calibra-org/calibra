import { test } from "@japa/runner";

import { OrderStatus } from "#enums/order_status";
import Order from "#models/order";
import { MOCK_PSP_DEV_WEBHOOK_SECRET, MOCK_PSP_SIGNATURE_HEADER } from "#services/payments/providers/mock_provider";
import { signHmacSha256 } from "#services/payments/psp_signature";
import { createTaxableProduct } from "#tests/helpers/cart";
import { authorityOf, checkoutWithMock, clickOutcome, resetWithMockGateway } from "#tests/helpers/mock_psp";

/**
 * `POST /api/v1/payment/webhook/:gateway_code` — server-to-server PSP notifications, HMAC-signed.
 * The body is the mock PSP's notification shape; the ledger key is separate from the browser
 * callback so either arrival order is safe.
 */
test.group("POST /api/v1/payment/webhook/:gateway_code", (group) => {
    group.each.setup(async () => {
        await resetWithMockGateway();
    });

    test("valid signature for a paid authority verifies the order (200, spec-conformant)", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product);
        const authority = authorityOf(submit.body.payment.redirect_url!);
        await clickOutcome(client, submit.body.payment.redirect_url!, "bank_timeout");

        const payload = { authority, status: "PAID", amount: 0, currency: "IRR", order_id: "x" };
        const body = JSON.stringify(payload);
        const response = await client
            .post("/api/v1/payment/webhook/mock")
            .header("Content-Type", "application/json")
            .header(MOCK_PSP_SIGNATURE_HEADER, signHmacSha256(body, MOCK_PSP_DEV_WEBHOOK_SECRET))
            .json(payload);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.deepEqual(response.body().data, { received: true, outcome: "verified" });
        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
        assert.equal(order.status, OrderStatus.Processing);
    });

    test("bad or missing signature → 401 and nothing changes", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product);
        const authority = authorityOf(submit.body.payment.redirect_url!);
        await clickOutcome(client, submit.body.payment.redirect_url!, "bank_timeout");
        const payload = { authority, status: "PAID" };
        const body = JSON.stringify(payload);

        const forged = await client
            .post("/api/v1/payment/webhook/mock")
            .header("Content-Type", "application/json")
            .header(MOCK_PSP_SIGNATURE_HEADER, signHmacSha256(body, "wrong-secret"))
            .json(payload);
        forged.assertStatus(401);
        const unsigned = await client.post("/api/v1/payment/webhook/mock").json(payload);
        unsigned.assertStatus(401);

        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
        assert.equal(order.status, OrderStatus.Pending);
    });

    test("the mock PSP is mounted outside production and answers like ZarinPal", async ({ client, assert }) => {
        const response = await client.post("/__mock/psp/pg/v4/payment/request.json").json({ merchant_id: "not-a-uuid" });
        response.assertStatus(401);
        assert.equal(response.body().errors.code, -10);
    });

    test("gateway without webhook support → 422", async ({ client }) => {
        const response = await client.post("/api/v1/payment/webhook/cod").json({});
        response.assertStatus(422);
    });
});
