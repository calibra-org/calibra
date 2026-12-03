import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { isOfflinePaymentMethod, OrderPaymentStatus, resolveOrderPaymentStatus } from "#enums/order_payment_status";
import { OrderStatus } from "#enums/order_status";

/**
 * The decision table behind `payment_status`. Pure, so every row runs without a database. The
 * offline rows are the regression: an offline order is never paid until `date_paid_at` is stamped.
 */
const PAID_AT = DateTime.utc();

const base = { datePaidAt: null, grandTotal: 1_000_000, refundedTotal: 0 };

test.group("resolveOrderPaymentStatus", () => {
    test("{label}")
        .with([
            {
                label: "cod on_hold → awaiting_collection",
                input: { status: OrderStatus.OnHold, paymentMethodCode: "cod" },
                expected: OrderPaymentStatus.AwaitingCollection,
            },
            {
                label: "cod pending → awaiting_collection",
                input: { status: OrderStatus.Pending, paymentMethodCode: "cod" },
                expected: OrderPaymentStatus.AwaitingCollection,
            },
            {
                label: "bank_transfer on_hold → awaiting_transfer",
                input: { status: OrderStatus.OnHold, paymentMethodCode: "bank_transfer" },
                expected: OrderPaymentStatus.AwaitingTransfer,
            },
            {
                label: "cod draft → awaiting_payment (a draft is not placed, nobody collects)",
                input: { status: OrderStatus.Draft, paymentMethodCode: "cod" },
                expected: OrderPaymentStatus.AwaitingPayment,
            },
            {
                label: "bank_transfer draft → awaiting_payment",
                input: { status: OrderStatus.Draft, paymentMethodCode: "bank_transfer" },
                expected: OrderPaymentStatus.AwaitingPayment,
            },
            {
                label: "mock pending → awaiting_payment",
                input: { status: OrderStatus.Pending, paymentMethodCode: "mock" },
                expected: OrderPaymentStatus.AwaitingPayment,
            },
            {
                label: "zarinpal draft → awaiting_payment",
                input: { status: OrderStatus.Draft, paymentMethodCode: "zarinpal" },
                expected: OrderPaymentStatus.AwaitingPayment,
            },
            {
                label: "no method → awaiting_payment",
                input: { status: OrderStatus.Pending, paymentMethodCode: null },
                expected: OrderPaymentStatus.AwaitingPayment,
            },
            {
                label: "cod with date_paid_at → paid",
                input: { status: OrderStatus.Processing, paymentMethodCode: "cod", datePaidAt: PAID_AT },
                expected: OrderPaymentStatus.Paid,
            },
            {
                label: "zarinpal processing → paid",
                input: { status: OrderStatus.Processing, paymentMethodCode: "zarinpal", datePaidAt: PAID_AT },
                expected: OrderPaymentStatus.Paid,
            },
            {
                label: "completed without a stamp → paid",
                input: { status: OrderStatus.Completed, paymentMethodCode: "cod" },
                expected: OrderPaymentStatus.Paid,
            },
            {
                label: "paid then cancelled (no refund) → paid",
                input: { status: OrderStatus.Cancelled, paymentMethodCode: "mock", datePaidAt: PAID_AT },
                expected: OrderPaymentStatus.Paid,
            },
            {
                label: "failed → failed",
                input: { status: OrderStatus.Failed, paymentMethodCode: "mock" },
                expected: OrderPaymentStatus.Failed,
            },
            {
                label: "cancelled unpaid cod → cancelled",
                input: { status: OrderStatus.Cancelled, paymentMethodCode: "cod" },
                expected: OrderPaymentStatus.Cancelled,
            },
            {
                label: "refunded status → refunded",
                input: { status: OrderStatus.Refunded, paymentMethodCode: "mock", datePaidAt: PAID_AT },
                expected: OrderPaymentStatus.Refunded,
            },
            {
                label: "part refunded → partially_refunded",
                input: { status: OrderStatus.Processing, paymentMethodCode: "mock", datePaidAt: PAID_AT, refundedTotal: 1 },
                expected: OrderPaymentStatus.PartiallyRefunded,
            },
            {
                label: "refunds cover the total → refunded",
                input: {
                    status: OrderStatus.Completed,
                    paymentMethodCode: "mock",
                    datePaidAt: PAID_AT,
                    refundedTotal: 1_000_000,
                },
                expected: OrderPaymentStatus.Refunded,
            },
            {
                label: "refunded one minor unit short → partially_refunded",
                input: { status: OrderStatus.Completed, paymentMethodCode: "mock", datePaidAt: PAID_AT, refundedTotal: 999_999 },
                expected: OrderPaymentStatus.PartiallyRefunded,
            },
        ])
        .run(({ assert }, row) => {
            assert.equal(resolveOrderPaymentStatus({ ...base, ...row.input }), row.expected);
        });

    test("offline method detection covers exactly cod and bank_transfer", ({ assert }) => {
        assert.isTrue(isOfflinePaymentMethod("cod"));
        assert.isTrue(isOfflinePaymentMethod("bank_transfer"));
        assert.isFalse(isOfflinePaymentMethod("mock"));
        assert.isFalse(isOfflinePaymentMethod("zarinpal"));
        assert.isFalse(isOfflinePaymentMethod("toString"));
        assert.isFalse(isOfflinePaymentMethod(null));
    });
});
