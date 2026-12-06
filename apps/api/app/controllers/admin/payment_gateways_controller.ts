import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";

import { can } from "#authz/capabilities";
import { GatewayNotImplementedException } from "#exceptions/payment_exceptions";
import PaymentGateway from "#models/payment_gateway";
import { paymentAdapterRegistry } from "#services/payment_adapter_registry";
import { ensureRegisteredGatewayRows } from "#services/payments/gateway_catalog";
import { paymentUrls } from "#services/payments/payment_urls";
import { adminPaymentGatewaysView } from "#table_views/admin/payment_gateways";
import PaymentGatewayTransformer, {
    isSecretSetting,
    readImplementationStatus,
    SENSITIVE_KEYS,
    SENSITIVE_MASK,
} from "#transformers/payment_gateway_transformer";
import {
    adminPaymentGatewayListValidator,
    adminPaymentGatewayUpdateValidator,
} from "#validators/admin/payment_gateway_validator";

/**
 * Admin CRUD over `payment_gateways`. Read-side masks sensitive setting keys
 * (`merchant_id`, `api_key`, …) via {@link PaymentGatewayTransformer}; the underlying values
 * round-trip safely because PATCH treats missing keys as "leave existing value alone".
 */
export default class AdminPaymentGatewaysController {
    async index(ctx: HttpContext) {
        const parsed = await ctx.request.validateUsing(adminPaymentGatewayListValidator);
        await ensureRegisteredGatewayRows();
        /** Rows whose adapter isn't registered here (e.g. the dev-only mock in production) stay hidden. */
        const query = PaymentGateway.query().whereIn("code", paymentAdapterRegistry.codes());
        const { data: rows, meta } = await adminPaymentGatewaysView.run<PaymentGateway>(query, parsed);
        /** Settings (provider configuration, masked secrets) are for `payments.manage` only (§4.2). */
        const withSettings = can(ctx.auth.getUserOrFail().role, "payments.manage");
        return {
            data: await Promise.all(
                rows.map(async (row) => {
                    const shaped = await withCallbackUrl(row);
                    if (withSettings) return shaped;
                    const { settings: _settings, ...rest } = shaped;
                    return rest;
                }),
            ),
            meta,
        };
    }

    async show(ctx: HttpContext) {
        const gateway = await this.findOrFail(ctx.params.id);
        return { data: await withCallbackUrl(gateway) };
    }

    async update(ctx: HttpContext) {
        const gateway = await this.findOrFail(ctx.params.id);
        const payload = await ctx.request.validateUsing(adminPaymentGatewayUpdateValidator);
        if (payload.enabled === true && readImplementationStatus(gateway) === "stub") {
            /**
             * Operator cannot flip a stub gateway to enabled — neither the storefront submit
             * flow nor a stray PSP callback could complete against it, so the toggle is
             * load-bearing dishonesty. A future PSP integration ships a real adapter and bumps
             * the seed row's `implementation_status` to `"live"` in the same PR.
             */
            throw new GatewayNotImplementedException(gateway.code, "enable");
        }
        if (payload.enabled !== undefined) gateway.enabled = payload.enabled;
        if (payload.ordering !== undefined) gateway.ordering = payload.ordering;
        if (payload.settings) {
            const existing = (gateway.settings as Record<string, unknown>) ?? {};
            const incoming = dropMaskEchoes(gateway.code, payload.settings);
            if (Object.keys(incoming).length > 0) gateway.settings = { ...existing, ...incoming };
        }
        if (payload.supports) {
            const existing = (gateway.supports as Record<string, unknown>) ?? {};
            gateway.supports = { ...existing, ...payload.supports };
        }
        await gateway.save();
        return { data: await withCallbackUrl(gateway) };
    }

    private async findOrFail(id: unknown): Promise<PaymentGateway> {
        const numericId = Number(id);
        if (!Number.isFinite(numericId)) {
            throw new Exception("Payment gateway not found", { status: 404, code: "E_NOT_FOUND" });
        }
        const row = await PaymentGateway.find(numericId);
        if (!row || !paymentAdapterRegistry.has(row.code)) {
            throw new Exception("Payment gateway not found", { status: 404, code: "E_NOT_FOUND" });
        }
        return row;
    }
}

/**
 * A client that round-trips the masked GET response would otherwise overwrite a stored secret with
 * the literal mask. Sensitive keys whose value is exactly the mask are treated as "unchanged".
 */
function dropMaskEchoes(code: string, settings: Record<string, unknown>): Record<string, unknown> {
    const kept: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(settings)) {
        if ((SENSITIVE_KEYS.has(key) || isSecretSetting(code, key)) && value === SENSITIVE_MASK) continue;
        kept[key] = value;
    }
    return kept;
}

/**
 * The admin shape plus `callback_url`: the address the PSP calls back for this gateway, which the
 * owner pastes into the provider's panel. Resolved per tenant like the engine does it.
 */
async function withCallbackUrl(gateway: PaymentGateway) {
    return {
        ...new PaymentGatewayTransformer(gateway).forAdmin(),
        callback_url: await paymentUrls.callbackUrl(gateway.code),
    };
}
