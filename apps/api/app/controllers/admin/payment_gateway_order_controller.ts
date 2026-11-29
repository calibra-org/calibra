import type { HttpContext } from "@adonisjs/core/http";

import PaymentGateway from "#models/payment_gateway";
import { recordAudit } from "#services/admin_audit_log_service";
import { paymentAdapterRegistry } from "#services/payment_adapter_registry";
import { ensureRegisteredGatewayRows } from "#services/payments/gateway_catalog";
import { reorderSiblings, withReorderErrors } from "#services/reorder_service";
import PaymentGatewayTransformer from "#transformers/payment_gateway_transformer";
import { adminReorderValidator } from "#validators/admin/reorder_validator";

/**
 * `POST /api/v1/admin/payment-gateways/reorder` — the checkout order of the payment methods, set by
 * dragging rows in Settings → Payments. `ids` must be every gateway the admin list shows (the rows
 * with a registered adapter). An unchanged order writes nothing and records no audit row.
 */
export default class AdminPaymentGatewayOrderController {
    async update(ctx: HttpContext) {
        const { ids } = await ctx.request.validateUsing(adminReorderValidator);
        await ensureRegisteredGatewayRows();
        const { changed, rows } = await withReorderErrors(ctx, () =>
            reorderSiblings({
                model: PaymentGateway,
                attribute: "ordering",
                ids,
                scope: (query) => query.whereIn("code", paymentAdapterRegistry.codes()),
            }),
        );
        if (changed) {
            await recordAudit({
                ctx,
                action: "payment_gateways.reorder",
                entityKind: "payment_gateway",
                entityId: null,
                payload: { ids },
            });
        }
        return { data: rows.map((row) => new PaymentGatewayTransformer(row).forAdmin()) };
    }
}
