import factory from "@adonisjs/lucid/factories";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import OrderRefund from "#models/order_refund";
import { nextNumber } from "#services/tenant_numbering_service";
import { testTenantId } from "#tests/helpers/tenant";

/**
 * Bare {@link OrderRefund} factory. Tests that exercise the controller/service flow should call
 * `refund_service.create(...)` directly so the side effects (state machine, restock, audit note)
 * actually fire — this factory exists for unit tests that want to fixture a refund row in
 * isolation (e.g. seeding "prior refund" state for amount-validation specs).
 */
export const OrderRefundFactory = factory
    .define(OrderRefund, async () => {
        const tenantId = await testTenantId();
        return {
            tenantId,
            orderId: 0 as unknown as bigint,
            refundNumber: await nextNumber("refund", { client: db.connection(), tenantId }),
            amountMinor: 1_000_000,
            taxAmountMinor: 0,
            reason: null,
            refundedByUserId: null,
            restockRequested: false,
            gatewayRefundId: null,
            idempotencyKey: null,
            processedAt: DateTime.utc(),
            attributes: {},
        };
    })
    .build();
