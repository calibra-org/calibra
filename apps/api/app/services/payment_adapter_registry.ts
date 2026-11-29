import app from "@adonisjs/core/services/app";

import { GatewayNotConfiguredException, GatewayNotImplementedException } from "#exceptions/payment_exceptions";
import PaymentGateway from "#models/payment_gateway";
import { bankTransferGateway } from "#services/adapters/bank_transfer_gateway";
import type { PaymentAdapter } from "#services/adapters/base_redirect_gateway";
import { codGateway } from "#services/adapters/cod_gateway";
import { idpayProvider } from "#services/payments/providers/idpay_provider";
import { mockPspProvider } from "#services/payments/providers/mock_provider";
import { nextpayProvider } from "#services/payments/providers/nextpay_provider";
import { payirProvider } from "#services/payments/providers/payir_provider";
import { zarinpalProvider } from "#services/payments/providers/zarinpal_provider";
import { zibalProvider } from "#services/payments/providers/zibal_provider";
import type { PspProvider } from "#services/payments/psp_provider";
import { RedirectPspAdapter } from "#services/payments/redirect_psp_adapter";
import { maybeTenantId } from "#services/tenant_context";

/**
 * Registry of every payment adapter, keyed by gateway code. Adapters are stateless (settings
 * come from the gateway row at resolve time), so the map is built once at module load.
 *
 * Redirect PSPs register through {@link PaymentAdapterRegistry.registerPspProvider}, which wraps
 * the provider in the generic {@link RedirectPspAdapter} engine. Providers flagged `devOnly`
 * (the mock PSP) are skipped entirely when the registry is built for production, so their code
 * can't be resolved, listed, enabled or called there.
 *
 * Resolution throws {@link GatewayNotConfiguredException} when the code is not registered or its
 * `payment_gateways` row is missing/disabled, and {@link GatewayNotImplementedException} when the
 * provider is still a `stub`.
 */
export class PaymentAdapterRegistry {
    private readonly adapters = new Map<string, PaymentAdapter>();

    /**
     * @param options.includeDevOnly register `devOnly` providers (the mock PSP) — `false` in production.
     * @param options.allowSandbox let gateways run against a PSP sandbox; defaults to `includeDevOnly`
     *   so production refuses sandbox payments.
     */
    constructor(private readonly options: { includeDevOnly: boolean; allowSandbox?: boolean }) {}

    register(adapter: PaymentAdapter): void {
        this.adapters.set(adapter.code, adapter);
    }

    /** The one line a new PSP needs. Returns `false` when skipped (dev-only provider in production). */
    registerPspProvider(provider: PspProvider): boolean {
        if (provider.metadata.devOnly && !this.options.includeDevOnly) return false;
        this.register(
            new RedirectPspAdapter(provider, { allowSandbox: this.options.allowSandbox ?? this.options.includeDevOnly }),
        );
        return true;
    }

    has(code: string): boolean {
        return this.adapters.has(code);
    }

    codes(): string[] {
        return [...this.adapters.keys()];
    }

    all(): PaymentAdapter[] {
        return [...this.adapters.values()];
    }

    get(code: string): PaymentAdapter {
        const adapter = this.adapters.get(code);
        if (!adapter) {
            throw new GatewayNotConfiguredException(code, `No payment adapter registered for code "${code}"`);
        }
        return adapter;
    }

    /**
     * `live` for offline gateways and for providers whose metadata says so; `stub` for providers
     * not yet validated and for any code nothing registered (fail closed).
     */
    implementationStatus(code: string): "stub" | "live" {
        const adapter = this.adapters.get(code);
        if (!adapter) return "stub";
        return adapter.provider ? adapter.provider.status : "live";
    }

    /** DB-backed resolver by gateway code (callback / webhook paths). */
    async resolveForCode(code: string): Promise<{ adapter: PaymentAdapter; gateway: PaymentGateway }> {
        const adapter = this.get(code);
        const tenantId = maybeTenantId();
        /** Scope explicitly when a tenant context exists, so a BYPASSRLS connection can't pick another shop's row. */
        const gatewayQuery = PaymentGateway.query().where("code", code);
        if (tenantId !== null) gatewayQuery.where("tenant_id", String(tenantId));
        const gateway = await gatewayQuery.first();
        if (!gateway) {
            throw new GatewayNotConfiguredException(code, `Payment gateway row for code "${code}" not found`);
        }
        /** Stubs short-circuit before the enabled-check so every surface sees `E_GATEWAY_NOT_IMPLEMENTED`. */
        if (this.implementationStatus(code) === "stub") {
            throw new GatewayNotImplementedException(code, "verify");
        }
        if (!gateway.enabled) {
            throw new GatewayNotConfiguredException(code, `Payment gateway "${code}" is disabled`);
        }
        return { adapter, gateway };
    }

    async resolveForGatewayId(gatewayId: number | bigint): Promise<{ adapter: PaymentAdapter; gateway: PaymentGateway }> {
        const gateway = await PaymentGateway.find(Number(gatewayId));
        if (!gateway) {
            throw new GatewayNotConfiguredException(String(gatewayId), `Payment gateway id ${gatewayId} not found`);
        }
        const adapter = this.get(gateway.code);
        if (this.implementationStatus(gateway.code) === "stub") {
            throw new GatewayNotImplementedException(gateway.code, "init");
        }
        if (!gateway.enabled) {
            throw new GatewayNotConfiguredException(gateway.code, `Payment gateway "${gateway.code}" is disabled`);
        }
        return { adapter, gateway };
    }
}

/**
 * Builds the registry. Adding a PSP = one `registerPspProvider()` line below (plus its provider
 * class). Exported as a factory so tests can assert the production shape without booting in
 * production.
 */
export function createPaymentAdapterRegistry(options: {
    includeDevOnly: boolean;
    allowSandbox?: boolean;
}): PaymentAdapterRegistry {
    const registry = new PaymentAdapterRegistry(options);
    registry.registerPspProvider(zarinpalProvider);
    registry.registerPspProvider(idpayProvider);
    registry.registerPspProvider(nextpayProvider);
    registry.registerPspProvider(payirProvider);
    registry.registerPspProvider(zibalProvider);
    registry.registerPspProvider(mockPspProvider);
    registry.register(codGateway);
    registry.register(bankTransferGateway);
    return registry;
}

export const paymentAdapterRegistry = createPaymentAdapterRegistry({ includeDevOnly: !app.inProduction });
