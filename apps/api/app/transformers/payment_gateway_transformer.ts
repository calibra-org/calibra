import { BaseTransformer } from "@adonisjs/core/transformers";

import type PaymentGateway from "#models/payment_gateway";
import { paymentAdapterRegistry } from "#services/payment_adapter_registry";

/** Setting keys treated as secret. Always masked on GET, accepted as-is on PATCH. */
const SENSITIVE_KEYS = new Set([
    "merchant_id",
    "api_key",
    "secret",
    "secret_key",
    "client_secret",
    "private_key",
    "password",
    "token",
    "access_token",
    "webhook_secret",
]);
const MASK = "***";

/**
 * Owns `/api/v1/admin/payment-gateways/*` response shape. The default `forList` masks every
 * sensitive setting key so a leaked admin GET response never spills credentials; PATCH accepts
 * the unmasked value when admins want to rotate.
 */
export default class PaymentGatewayTransformer extends BaseTransformer<PaymentGateway> {
    toObject() {
        return this.forAdmin();
    }

    forStorefront() {
        const gateway = this.resource;
        return {
            id: Number(gateway.id),
            code: gateway.code,
            enabled: gateway.enabled,
            ordering: gateway.ordering,
            supports: (gateway.supports as Record<string, unknown>) ?? {},
            implementation_status: readImplementationStatus(gateway),
        };
    }

    forAdmin() {
        const gateway = this.resource;
        return {
            ...this.forStorefront(),
            settings: this.maskedSettings(gateway),
            provider: providerDescriptor(gateway.code),
            created_at: gateway.createdAt?.toISO() ?? null,
            updated_at: gateway.updatedAt?.toISO() ?? null,
        };
    }

    private maskedSettings(gateway: PaymentGateway): Record<string, unknown> {
        const raw = (gateway.settings as Record<string, unknown>) ?? {};
        const masked: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(raw)) {
            if (isSecretSetting(gateway.code, key)) {
                masked[key] = typeof value === "string" && value.length > 0 ? MASK : "";
            } else {
                masked[key] = value;
            }
        }
        return masked;
    }
}

export { MASK as SENSITIVE_MASK, SENSITIVE_KEYS };

/** A key is secret when it is in the static list or the provider's settings schema types it `secret`. */
export function isSecretSetting(code: string, key: string): boolean {
    if (SENSITIVE_KEYS.has(key)) return true;
    if (!paymentAdapterRegistry.has(code)) return false;
    const field = paymentAdapterRegistry.get(code).provider?.settings.find((f) => f.key === key);
    return field?.type === "secret";
}

/**
 * `"stub"` means the registry resolves the code but every lifecycle method throws
 * `E_GATEWAY_NOT_IMPLEMENTED`; `"live"` means the adapter is usable. The source of truth is the
 * registered provider's metadata (so shipping a provider never needs a seeder change); the row's
 * `attributes.implementation_status` is informational only. Unregistered codes are `"stub"`.
 */
export function readImplementationStatus(gateway: PaymentGateway): "stub" | "live" {
    return paymentAdapterRegistry.implementationStatus(gateway.code);
}

/**
 * Admin-facing provider descriptor: localized name, whether it is a test-only provider, the
 * settings form schema, and capability flags. `null` for codes with no registered adapter.
 */
export function providerDescriptor(code: string) {
    if (!paymentAdapterRegistry.has(code)) return null;
    const adapter = paymentAdapterRegistry.get(code);
    const meta = adapter.provider;
    if (!meta) {
        return {
            kind: "offline" as const,
            display_name: null,
            dev_only: false,
            amount_unit: "rial" as const,
            capabilities: { refunds: adapter.capabilities.refunds, partial_refunds: false, inquiry: false, webhook: false },
            settings_schema: [],
        };
    }
    return {
        kind: "redirect" as const,
        display_name: meta.displayName,
        dev_only: meta.devOnly ?? false,
        amount_unit: meta.amountUnit,
        capabilities: {
            refunds: adapter.capabilities.refunds,
            partial_refunds: meta.capabilities.partialRefunds,
            inquiry: meta.capabilities.inquiry,
            webhook: meta.capabilities.webhook,
        },
        settings_schema: meta.settings.map((field) => ({
            key: field.key,
            type: field.type,
            label: field.label,
            help: field.help ?? null,
            required: field.required ?? false,
            default: field.default ?? null,
            options: field.options ? field.options.map((o) => ({ value: o.value, label: o.label })) : null,
        })),
    };
}
