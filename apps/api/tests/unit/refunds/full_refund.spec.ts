import { test } from "@japa/runner";

import { OrderStatus } from "#enums/order_status";
import OrderNote from "#models/order_note";
import OrderStatusHistory from "#models/order_status_history";
import { refundService } from "#services/refund_service";
import { createTaxableProduct } from "#tests/helpers/cart";
import { makeDraftOrder } from "#tests/helpers/orders";
import { advanceOrderTo, resetWithPhase07 } from "#tests/helpers/refunds";

test.group("refund_service.create — full refund", (group) => {
    group.each.setup(async () => {
        await resetWithPhase07();
    });

    test("refund sum == grand_total transitions order to refunded", async ({ assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const order = await makeDraftOrder({
            customerId: null,
            productId: Number(product.id),
            quantity: 5,
            price: 1_000_000,
        });
        await advanceOrderTo(order, OrderStatus.Completed);
        const grandTotal = Number(order.grandTotal);

        await refundService.create(order.id, { amountMinor: grandTotal });
        await order.refresh();

        assert.equal(order.status, OrderStatus.Refunded);

        const history = await OrderStatusHistory.query().where("order_id", Number(order.id)).orderBy("id", "asc");
        const last = history.at(-1)!;
        assert.equal(last.toStatus, OrderStatus.Refunded);
    });

    test("no note is written beside the refund (the refund is its own activity record)", async ({ assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const order = await makeDraftOrder({
            customerId: null,
            productId: Number(product.id),
            quantity: 2,
            price: 1_000_000,
        });
        await advanceOrderTo(order, OrderStatus.Completed);

        const refund = await refundService.create(order.id, { amountMinor: 500_000, reason: "smoke" });

        assert.equal(refund.reason, "smoke");
        const notes = await OrderNote.query().where("order_id", Number(order.id));
        assert.isUndefined(notes.find((n) => (n.attributes as Record<string, unknown> | null)?.source === "refund_service"));
    });

    test("two partials summing to grand_total transition order", async ({ assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const order = await makeDraftOrder({
            customerId: null,
            productId: Number(product.id),
            quantity: 2,
            price: 1_000_000,
        });
        await advanceOrderTo(order, OrderStatus.Completed);

        await refundService.create(order.id, { amountMinor: 1_500_000 });
        await order.refresh();
        assert.equal(order.status, OrderStatus.Completed);

        await refundService.create(order.id, { amountMinor: 500_000 });
        await order.refresh();
        assert.equal(order.status, OrderStatus.Refunded);
    });
});
