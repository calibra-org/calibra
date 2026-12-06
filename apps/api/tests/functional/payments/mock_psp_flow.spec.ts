import { test } from "@japa/runner";

import { OrderStatus } from "#enums/order_status";
import { PaymentAttemptStatus } from "#enums/payment_attempt_status";
import Customer from "#models/customer";
import InventoryItem from "#models/inventory_item";
import Order from "#models/order";
import PaymentAttempt from "#models/payment_attempt";
import ProcessedWebhookEvent from "#models/processed_webhook_event";
import { createTaxableProduct } from "#tests/helpers/cart";
import { makeUser } from "#tests/helpers/members";
import {
    checkoutWithMock,
    clickOutcome,
    configureMockGateway,
    followCallback,
    mockPayment,
    pathOf,
    resetWithMockGateway,
} from "#tests/helpers/mock_psp";

/**
 * End-to-end payment flow against the mock PSP over real HTTP:
 * cart → checkout submit (Idempotency-Key) → mock request.json → hosted page outcome →
 * callback → verify.json → order / attempt / stock → shopper return page.
 */

async function stockOf(productId: number | bigint): Promise<number> {
    const row = await InventoryItem.query().where("product_id", Number(productId)).firstOrFail();
    return row.stockQuantity;
}

async function latestAttempt(orderId: number): Promise<PaymentAttempt> {
    return PaymentAttempt.query().where("order_id", orderId).orderBy("id", "desc").firstOrFail();
}

async function runReconcile(args: string[] = ["--window=0"]) {
    const ace = await import("@adonisjs/core/services/ace");
    const command = await ace.default.exec("payments:reconcile", args);
    return command;
}

test.group("Mock PSP — successful payment", (group) => {
    group.each.setup(async () => {
        await resetWithMockGateway();
    });

    test("checkout → mock page → success → callback verifies, order processing, stock kept, shopper sees success", async ({
        client,
        assert,
    }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const before = await stockOf(product.id);

        const submit = await checkoutWithMock(client, product, { quantity: 2 });
        assert.equal(submit.status, 200);
        const redirectUrl = submit.body.payment.redirect_url!;
        assert.match(redirectUrl, /\/__mock\/psp\/pg\/StartPay\/A\d{35}$/);
        assert.equal(submit.body.data.status, "pending");
        assert.equal(await stockOf(product.id), before - 2, "stock is reserved at submit");

        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
        const attempt = await latestAttempt(Number(order.id));
        assert.equal(attempt.status, PaymentAttemptStatus.AwaitingCallback);
        assert.equal(Number(attempt.amountMinor), Number(order.grandTotal));
        const psp = mockPayment(redirectUrl);
        assert.equal(psp.amount, Number(order.grandTotal), "rial amount reaches the PSP unchanged");
        assert.equal(psp.merchantName, "فروشگاه تست");
        assert.match(psp.callbackUrl, /\/api\/v1\/payment\/callback\/mock\?tenant=test$/);

        const page = await client.get(pathOf(redirectUrl));
        page.assertStatus(200);
        assert.include(page.text(), "درگاه آزمایشی");
        assert.include(page.text(), "فروشگاه تست");
        assert.include(page.text(), 'dir="rtl"');

        const click = await clickOutcome(client, redirectUrl, "success");
        assert.equal(click.status, 302);
        assert.match(click.location!, /Status=OK/);
        assert.include(click.location!, `Authority=${attempt.gatewayAuthority}`);

        const landing = await followCallback(client, click.location!);
        assert.include(landing, "/__mock/shop/checkout/success");
        assert.include(landing, `order_key=${order.orderKey}`);
        assert.include(landing, `order_number=${order.orderNumber}`);

        await order.refresh();
        await attempt.refresh();
        assert.equal(order.status, OrderStatus.Processing);
        assert.equal(attempt.status, PaymentAttemptStatus.Verified);
        assert.equal(attempt.gatewayTransactionId, String(psp.refId));
        assert.equal(order.transactionId, String(psp.refId));
        assert.equal((attempt.gatewayPayload as Record<string, unknown>).card_pan_masked, psp.cardPan);
        assert.match(psp.cardPan, /^\d{6}\*{6}\d{4}$/);
        assert.notProperty(attempt.gatewayPayload as Record<string, unknown>, "merchant_id");
        assert.equal(psp.verifyCalls, 1);
        assert.equal(await stockOf(product.id), before - 2, "a paid order keeps its stock");

        const returnPage = await client.get(pathOf(landing));
        returnPage.assertStatus(200);
        assert.include(returnPage.text(), "پرداخت با موفقیت انجام شد");
        assert.include(returnPage.text(), String(order.orderNumber));
    });

    test("admin payment attempts expose reference id + masked PAN from the flow", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        const submit = await checkoutWithMock(client, product);
        const click = await clickOutcome(client, submit.body.payment.redirect_url!, "success");
        await followCallback(client, click.location!);
        const psp = mockPayment(submit.body.payment.redirect_url!);

        const admin = await makeUser({
            email: "psp-admin@raayti.dev",
            passwordHash: "Passw0rd1!",
            role: "owner",
            locale: "fa",
        });
        await Customer.create({ userId: admin.id, firstName: "A", lastName: "D", countryDefault: "IR" });
        const response = await client
            .get("/api/v1/admin/payment-attempts")
            .qs({ "filter[]": `order_id:eq:${submit.body.data.id}` })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const [row] = response.body().data as Array<Record<string, unknown>>;
        assert.equal(row.status, "verified");
        assert.equal(row.reference_id, String(psp.refId));
        assert.equal(row.card_pan_masked, psp.cardPan);
    });

    test("replayed submit with the same Idempotency-Key returns the same payment URL and one attempt", async ({
        client,
        assert,
    }) => {
        const product = await createTaxableProduct({ regularPrice: 700_000 });
        const first = await checkoutWithMock(client, product, { idempotencyKey: "psp-idem-1" });
        const replay = await client
            .post("/api/v1/checkout/submit")
            .cookie("cart_token", first.token)
            .header("Idempotency-Key", "psp-idem-1");
        replay.assertStatus(200);
        assert.equal(replay.body().payment.redirect_url, first.body.payment.redirect_url);
        const attempts = await PaymentAttempt.query().where("order_id", first.body.data.id);
        assert.lengthOf(attempts, 1);
    });

    test("Toman merchants: the PSP receives amount / 10 with currency IRT and verify still matches", async ({
        client,
        assert,
    }) => {
        await configureMockGateway({ amount_unit: "toman" });
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product);
        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
        const psp = mockPayment(submit.body.payment.redirect_url!);
        assert.equal(psp.currency, "IRT");
        assert.equal(psp.amount, Number(order.grandTotal) / 10);

        const click = await clickOutcome(client, submit.body.payment.redirect_url!, "success");
        await followCallback(client, click.location!);
        await order.refresh();
        assert.equal(order.status, OrderStatus.Processing);
    });
});

test.group("Mock PSP — failed and cancelled payments", (group) => {
    group.each.setup(async () => {
        await resetWithMockGateway();
    });

    test("{outcome}: callback NOK → attempt failed, order failed, stock released, shopper sees the reason")
        .with([
            { outcome: "cancel", failure: "انصراف توسط کاربر" },
            { outcome: "insufficient_funds", failure: "موجودی کافی نیست" },
            { outcome: "card_blocked", failure: "کارت مسدود است" },
            { outcome: "wrong_pin", failure: "رمز دوم یا کد OTP نادرست است" },
        ])
        .run(async ({ client, assert }, { outcome, failure }) => {
            const product = await createTaxableProduct({ regularPrice: 1_000_000 });
            const before = await stockOf(product.id);
            const submit = await checkoutWithMock(client, product);
            const redirectUrl = submit.body.payment.redirect_url!;

            const click = await clickOutcome(client, redirectUrl, outcome);
            assert.match(click.location!, /Status=NOK/);
            assert.equal(mockPayment(redirectUrl).failureReason, failure);

            const landing = await followCallback(client, click.location!);
            assert.include(landing, "/__mock/shop/checkout/failed");
            assert.include(landing, "reason=psp_failed");

            const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
            const attempt = await latestAttempt(Number(order.id));
            assert.equal(order.status, OrderStatus.Failed);
            assert.equal(attempt.status, PaymentAttemptStatus.Failed);
            assert.equal(attempt.errorCode, "psp_failed");
            assert.equal(mockPayment(redirectUrl).verifyCalls, 0, "a NOK return is never verified");
            assert.equal(await stockOf(product.id), before, "stock is released");

            const page = await client.get(pathOf(landing)).header("Accept-Language", "fa");
            page.assertStatus(200);
            assert.include(page.text(), "پرداخت ناموفق بود");
        });

    test("amount tampering: the locked attempt amount differs from what the PSP captured → amount_mismatch, order failed", async ({
        client,
        assert,
    }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const before = await stockOf(product.id);
        const submit = await checkoutWithMock(client, product);
        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
        const attempt = await latestAttempt(Number(order.id));
        attempt.amountMinor = Number(attempt.amountMinor) + 10_000;
        await attempt.save();

        const click = await clickOutcome(client, submit.body.payment.redirect_url!, "success");
        const landing = await followCallback(client, click.location!);
        assert.include(landing, "reason=amount_mismatch");

        await order.refresh();
        await attempt.refresh();
        assert.equal(order.status, OrderStatus.Failed);
        assert.equal(attempt.status, PaymentAttemptStatus.Failed);
        assert.equal(attempt.errorCode, "amount_mismatch");
        assert.isNull(attempt.gatewayTransactionId);
        assert.equal(await stockOf(product.id), before);
    });

    test("forged OK callback for an unpaid authority → verify says not paid (-51), order failed", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 900_000 });
        const submit = await checkoutWithMock(client, product);
        const psp = mockPayment(submit.body.payment.redirect_url!);
        const forged = `${psp.callbackUrl}&Authority=${psp.authority}&Status=OK`;

        const landing = await followCallback(client, forged);
        assert.include(landing, "reason=psp_not_paid");
        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
        assert.equal(order.status, OrderStatus.Failed);
    });

    test("callback for an unknown authority redirects to the failure page without leaking internals", async ({
        client,
        assert,
    }) => {
        const response = await client
            .get("/api/v1/payment/callback/mock")
            .qs({ tenant: "test", Authority: "A00000000000000000000000000000000000", Status: "OK" })
            .redirects(0);
        assert.equal(response.status(), 302);
        const landing = response.header("location") as string;
        assert.include(landing, "reason=attempt_not_found");
    });
});

test.group("Mock PSP — duplicate delivery, webhooks, delays and reconcile", (group) => {
    group.each.setup(async () => {
        await resetWithMockGateway();
    });

    test("duplicate callback: delivered twice, verified once, one ledger row, one processing transition", async ({
        client,
        assert,
    }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product);
        const redirectUrl = submit.body.payment.redirect_url!;

        const click = await clickOutcome(client, redirectUrl, "duplicate_callback");
        assert.equal(mockPayment(redirectUrl).callbackDeliveries, 2);
        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
        assert.equal(order.status, OrderStatus.Processing, "the server-side duplicate already settled the order");

        const landing = await followCallback(client, click.location!);
        assert.include(landing, "/checkout/success");

        const attempt = await latestAttempt(Number(order.id));
        assert.equal(attempt.status, PaymentAttemptStatus.Verified);
        assert.equal(mockPayment(redirectUrl).verifyCalls, 1);
        const ledger = await ProcessedWebhookEvent.query().where("event_id", attempt.gatewayAuthority!);
        assert.lengthOf(ledger, 1);
        await order.load("statusHistory");
        const toProcessing = order.statusHistory.filter(
            (h) => (h as unknown as { toStatus: string }).toStatus === OrderStatus.Processing,
        );
        assert.lengthOf(toProcessing, 1);
    });

    test("signed webhook settles the payment before the shopper returns; the callback then just shows success", async ({
        client,
        assert,
    }) => {
        await configureMockGateway({ webhook_enabled: true });
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product);
        const redirectUrl = submit.body.payment.redirect_url!;
        assert.match(mockPayment(redirectUrl).webhookUrl ?? "", /\/api\/v1\/payment\/webhook\/mock\?tenant=test$/);

        const click = await clickOutcome(client, redirectUrl, "success");
        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
        const attempt = await latestAttempt(Number(order.id));
        assert.equal(attempt.status, PaymentAttemptStatus.Verified);
        assert.equal((attempt.gatewayPayload as Record<string, unknown>).verified_via, "webhook");

        const landing = await followCallback(client, click.location!);
        assert.include(landing, "/checkout/success");
        assert.equal(mockPayment(redirectUrl).verifyCalls, 1);
    });

    test("bank timeout: paid at the PSP but no callback → order pending until reconcile auto-verifies it", async ({
        client,
        assert,
    }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const before = await stockOf(product.id);
        const submit = await checkoutWithMock(client, product);
        const redirectUrl = submit.body.payment.redirect_url!;

        const click = await clickOutcome(client, redirectUrl, "bank_timeout");
        assert.equal(click.status, 200);
        assert.isNull(click.location);
        assert.include(click.text, "در انتظار پاسخ بانک");

        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
        assert.equal(order.status, OrderStatus.Pending);

        const command = await runReconcile(["--window=0"]);
        assert.equal(command.exitCode, 0);
        await order.refresh();
        const attempt = await latestAttempt(Number(order.id));
        assert.equal(order.status, OrderStatus.Processing);
        assert.equal(attempt.status, PaymentAttemptStatus.Verified);
        assert.equal((attempt.gatewayPayload as Record<string, unknown>).verified_via, "reconcile");
        assert.equal(await stockOf(product.id), before - 1);
    });

    test("abandoned payment page past expiry → reconcile fails the order and releases stock", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const before = await stockOf(product.id);
        const submit = await checkoutWithMock(client, product);
        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);

        const inWindow = await runReconcile(["--window=0"]);
        assert.equal(inWindow.exitCode, 0);
        await order.refresh();
        assert.equal(order.status, OrderStatus.Pending, "still on the PSP page (IN_BANK) inside the expiry window → left alone");

        await runReconcile(["--window=0", "--expiry=0"]);
        await order.refresh();
        assert.equal(order.status, OrderStatus.Failed);
        assert.equal((await latestAttempt(Number(order.id))).errorCode, "psp_not_paid");
        assert.equal(await stockOf(product.id), before);
    });

    test("delayed settlement: callback verify is pending, shopper sees 'being reviewed', reconcile verifies after settlement", async ({
        client,
        assert,
    }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product);
        const redirectUrl = submit.body.payment.redirect_url!;

        const click = await clickOutcome(client, redirectUrl, "success_delayed", { delay_seconds: "1" });
        const landing = await followCallback(client, click.location!);
        assert.include(landing, "reason=verify_pending");
        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
        let attempt = await latestAttempt(Number(order.id));
        assert.equal(order.status, OrderStatus.Pending);
        assert.equal(attempt.status, PaymentAttemptStatus.AwaitingCallback);
        assert.equal(attempt.errorCode, "verify_pending");

        const page = await client.get(pathOf(landing));
        assert.include(page.text(), "در حال بررسی");

        await new Promise((resolve) => setTimeout(resolve, 1200));
        await runReconcile(["--window=0"]);
        await order.refresh();
        attempt = await latestAttempt(Number(order.id));
        assert.equal(order.status, OrderStatus.Processing);
        assert.equal(attempt.status, PaymentAttemptStatus.Verified);
    });

    test("verify timeout at callback leaves the attempt for reconcile instead of failing a paid order", async ({
        client,
        assert,
    }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product);
        const redirectUrl = submit.body.payment.redirect_url!;
        const click = await clickOutcome(client, redirectUrl, "success");

        await configureMockGateway({ failure_mode: "verify_timeout", timeout_ms: 300 });
        const landing = await followCallback(client, click.location!);
        assert.include(landing, "reason=verify_pending");
        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
        assert.equal(order.status, OrderStatus.Pending);
        assert.equal((await latestAttempt(Number(order.id))).errorCode, "gateway_timeout");

        await configureMockGateway({});
        await runReconcile(["--window=0"]);
        await order.refresh();
        assert.equal(order.status, OrderStatus.Processing);
    }).timeout(20_000);

    test("PSP 5xx on payment request → 502 E_PAYMENT_INIT_FAILED, nothing persisted, cart intact", async ({ client, assert }) => {
        await configureMockGateway({ failure_mode: "request_5xx" });
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const before = await stockOf(product.id);
        const submit = await checkoutWithMock(client, product);
        assert.equal(submit.status, 502);
        assert.equal(submit.body.errors?.[0]?.code, "E_PAYMENT_INIT_FAILED");
        assert.equal(submit.body.errors?.[0]?.reason, "gateway_server_error");
        assert.equal(await stockOf(product.id), before);
        assert.lengthOf(await Order.query().where("status", OrderStatus.Pending), 0);
        const cart = await client.get("/api/v1/cart").cookie("cart_token", submit.token);
        assert.lengthOf(cart.body().data.items, 1);
    });
});

test.group("Mock PSP — refunds", (group) => {
    group.each.setup(async () => {
        await resetWithMockGateway();
    });

    test("admin refund on a mock-paid order is executed at the PSP and records the PSP refund id", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product);
        const click = await clickOutcome(client, submit.body.payment.redirect_url!, "success");
        await followCallback(client, click.location!);

        const admin = await makeUser({
            email: "psp-refund@raayti.dev",
            passwordHash: "Passw0rd1!",
            role: "owner",
            locale: "fa",
        });
        await Customer.create({ userId: admin.id, firstName: "A", lastName: "R", countryDefault: "IR" });
        const response = await client
            .post(`/api/v1/admin/orders/${submit.body.data.id}/refunds`)
            .withGuard("api")
            .loginAs(admin)
            .json({ amount_minor: 100_000, reason: "test partial refund" });
        response.assertStatus(201);

        const psp = mockPayment(submit.body.payment.redirect_url!);
        assert.lengthOf(psp.refunds, 1);
        assert.equal(psp.refunds[0].amount, 100_000);
        const body = response.body() as { data: { gateway_refund_id?: string | null } };
        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);
        const attempt = await latestAttempt(Number(order.id));
        const recorded = (attempt.gatewayPayload as { refunds?: Array<{ refund_id: string }> }).refunds ?? [];
        assert.equal(recorded[0]?.refund_id, psp.refunds[0].refundId);
        if (body.data.gateway_refund_id !== undefined) assert.equal(body.data.gateway_refund_id, psp.refunds[0].refundId);
    });
});
