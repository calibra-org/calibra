import PaymentGateway from "#models/payment_gateway";
import { paymentAdapterRegistry } from "#services/payment_adapter_registry";
import { maybeTenantId } from "#services/tenant_context";

/**
 * Makes sure the current tenant has a `payment_gateways` row for every registered adapter, so a
 * newly registered provider shows up in the admin without a seeder or migration. Missing rows are
 * inserted **disabled** with empty settings, after the existing ones. Idempotent; must run in a
 * tenant context (the model rides the request transaction). Called from the admin gateway list
 * and the `payments:simulate` command.
 */
export async function ensureRegisteredGatewayRows(): Promise<number> {
    const tenantId = maybeTenantId();
    /** Scope explicitly when a tenant context exists (BYPASSRLS connections would otherwise see every shop's rows). */
    const existingQuery = PaymentGateway.query().select("code", "ordering");
    if (tenantId !== null) existingQuery.where("tenant_id", String(tenantId));
    const existing = await existingQuery;
    const known = new Set(existing.map((row) => row.code));
    let ordering = existing.reduce((max, row) => Math.max(max, Number(row.ordering ?? 0)), 0);
    let created = 0;
    for (const adapter of paymentAdapterRegistry.all()) {
        if (known.has(adapter.code)) continue;
        ordering += 1;
        await PaymentGateway.create({
            code: adapter.code,
            enabled: false,
            ordering,
            settings: {},
            supports: { refunds: adapter.capabilities.refunds },
            signedCallback: false,
            webhookSecretEnvKey: null,
            webhookSignatureHeader: null,
            attributes: { implementation_status: paymentAdapterRegistry.implementationStatus(adapter.code) },
        });
        created += 1;
    }
    return created;
}
