import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";

import Tenant from "#models/tenant";
import TenantDomain from "#models/tenant_domain";
import { shopHostFor } from "#services/platform/domain_suffixes";
import { PlatformAudit } from "#services/platform/platform_audit";
import { attachDomain, detachDomain, recheckDomain } from "#services/platform/shop_domains";
import { toTenantDomain } from "#transformers/platform/tenant_transformer";
import { attachDomainValidator } from "#validators/platform/domain_validator";

function admin() {
    return db.connection("postgres_admin");
}

async function loadTenant(id: string | number): Promise<Tenant | null> {
    return Tenant.query({ client: admin() }).where("id", id).whereNull("deleted_at").preload("domains").first();
}

/** The CNAME target a custom domain should point at — the tenant's primary subdomain. */
function cnameTargetOf(tenant: Tenant): string | null {
    const primary = tenant.domains.find((d) => d.isPrimary && d.kind === "subdomain") ?? tenant.domains.find((d) => d.isPrimary);
    return primary ? String(primary.domain) : shopHostFor(String(tenant.slug));
}

/**
 * Control-plane custom-domain orchestration (RULE C). The control plane only records intent — a
 * `tenant_domains` row with `tls_status=pending` and the CNAME the operator must create — while the
 * actual TLS issuance happens at the edge (Caddy on-demand). `recheck` runs the real DNS + TLS probe. Global connection; guarded by `platformAuth`.
 */
export default class PlatformDomainsController {
    /** Attach a custom domain; returns the row plus the CNAME target + pending TLS status. */
    async store(ctx: HttpContext) {
        const { domain } = await ctx.request.validateUsing(attachDomainValidator);
        const tenant = await loadTenant(ctx.params.id);
        if (!tenant) {
            return ctx.response.status(404).send({ errors: [{ message: "Tenant not found", code: "E_TENANT_NOT_FOUND" }] });
        }

        const row = await attachDomain(Number(tenant.id), domain);
        const created = await TenantDomain.query({ client: admin() }).where("id", Number(row.id)).firstOrFail();
        await PlatformAudit.record(ctx, {
            action: "domain.attach",
            entityKind: "domain",
            entityId: Number(created.id),
            tenantId: Number(tenant.id),
            payload: { domain },
        });

        ctx.response.status(201);
        return { data: toTenantDomain(created, cnameTargetOf(tenant)) };
    }

    /** Detach a custom domain. The auto-provisioned primary subdomain can't be removed. */
    async destroy(ctx: HttpContext) {
        const domain = await admin()
            .from("tenant_domains")
            .where("id", ctx.params.domainId)
            .where("tenant_id", ctx.params.id)
            .first();
        if (!domain) {
            return ctx.response.status(404).send({ errors: [{ message: "Domain not found", code: "E_DOMAIN_NOT_FOUND" }] });
        }
        if (domain.kind === "subdomain") {
            return ctx.response
                .status(409)
                .send({ errors: [{ message: "Can't detach the primary domain", code: "E_PRIMARY_DOMAIN" }] });
        }
        await detachDomain(Number(domain.tenant_id), domain.id);
        await PlatformAudit.record(ctx, {
            action: "domain.detach",
            entityKind: "domain",
            entityId: Number(domain.id),
            tenantId: Number(domain.tenant_id),
            payload: { domain: domain.domain },
        });
        return { data: { detached: true } };
    }

    /**
     * Re-probe a custom domain now: DNS against the CNAME target + a TLS handshake for the
     * certificate (see `DomainProbeService`), persisted on the row. Bounded by an 8s hard budget —
     * an overrun is 504 `E_PROBE_TIMEOUT`. Subdomain rows are covered by the edge wildcard and are
     * returned unchanged.
     */
    async recheck(ctx: HttpContext) {
        const tenant = await loadTenant(ctx.params.id);
        if (!tenant) {
            return ctx.response.status(404).send({ errors: [{ message: "Tenant not found", code: "E_TENANT_NOT_FOUND" }] });
        }
        const existing = tenant.domains.find((d) => String(d.id) === String(ctx.params.domainId));
        if (!existing) {
            return ctx.response.status(404).send({ errors: [{ message: "Domain not found", code: "E_DOMAIN_NOT_FOUND" }] });
        }
        if (existing.kind === "custom") {
            await recheckDomain(Number(tenant.id), existing.id);
        }
        const domain = await TenantDomain.query({ client: admin() }).where("id", Number(existing.id)).firstOrFail();
        await PlatformAudit.record(ctx, {
            action: "domain.recheck",
            entityKind: "domain",
            entityId: Number(domain.id),
            tenantId: Number(tenant.id),
            payload: { domain: String(domain.domain), dns_status: domain.dnsStatus, tls_status: domain.tlsStatus },
        });
        return { data: toTenantDomain(domain, cnameTargetOf(tenant)) };
    }
}
