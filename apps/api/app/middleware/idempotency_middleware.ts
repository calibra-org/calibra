import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";

import { PaymentAttemptStatus } from "#enums/payment_attempt_status";
import Order from "#models/order";
import PaymentAttempt from "#models/payment_attempt";

/**
 * Lifts the `Idempotency-Key` header off the request and replays a previously-stored response when
 * the same key arrives twice on `POST /checkout/submit`.
 *
 * Strategy:
 *   1. No header → just proceed (the controller still runs normally).
 *   2. Header present but no existing order — stash the key on `ctx` and proceed; the finalizer
 *      writes it to `orders.idempotency_key`. The UNIQUE constraint on that column is the actual
 *      anti-replay guarantee — concurrent requests with the same key serialize at the database
 *      insertion layer.
 *   3. Header present AND an existing order matches — short-circuit with the order's current
 *      state, so the second request observes whatever progress the first one's downstream payment
 *      flow has made — case (c) in `tests/functional/orders/checkout_idempotency.spec.ts`.
 */
export default class IdempotencyMiddleware {
    async handle(ctx: HttpContext, next: NextFn) {
        const raw = ctx.request.header("idempotency-key") ?? ctx.request.header("Idempotency-Key");
        const key = typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : null;
        if (!key) {
            return next();
        }

        const existing = await Order.query().where("idempotency_key", key).first();
        if (existing) {
            const { default: OrderTransformer } = await import("#transformers/order_transformer");
            await this.preloadForResponse(existing);
            ctx.response.header("Idempotency-Replay", "true");
            return ctx.response.ok({
                data: new OrderTransformer(existing).forDetail(),
                payment: {
                    gateway_id: existing.paymentGatewayIdSnapshot === null ? null : Number(existing.paymentGatewayIdSnapshot),
                    method_code: existing.paymentMethodCodeSnapshot ?? null,
                    redirect_url: await this.pendingRedirectUrl(existing),
                },
            });
        }

        ctx.idempotencyKey = key;
        return next();
    }

    /**
     * A replayed submit (shopper's network dropped after the order was created) must still get the
     * PSP page back: the latest attempt's hosted-page URL while it is awaiting the callback.
     */
    private async pendingRedirectUrl(order: Order): Promise<string | null> {
        if (!order.lastPaymentAttemptId) return null;
        const attempt = await PaymentAttempt.find(Number(order.lastPaymentAttemptId));
        if (!attempt || attempt.status !== PaymentAttemptStatus.AwaitingCallback) return null;
        const url = (attempt.gatewayPayload as Record<string, unknown> | null)?.redirect_url;
        return typeof url === "string" ? url : null;
    }

    private async preloadForResponse(order: Order): Promise<void> {
        await order.load("lineItems");
        await order.load("billingAddress");
        await order.load("shippingAddress");
        await order.load("shippingLines");
        await order.load("taxLines");
        await order.load("statusHistory");
    }
}

declare module "@adonisjs/core/http" {
    interface HttpContext {
        idempotencyKey?: string | null;
    }
}
