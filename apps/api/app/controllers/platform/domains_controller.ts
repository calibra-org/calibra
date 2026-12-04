import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import Tenant from "#models/tenant";
import TenantDomain from "#models/tenant_domain";
import { CacheInvalidation } from "#services/cache_invalidation";
import { DomainProbeService, probeLimits, ProbeTimeoutError, withTimeout } from "#services/platform/domain_probe_service";
import { isPlatformManagedDomain, shopHostFor } from "#services/platform/domain_suffixes";
import { HealthScoreService } from "#services/platform/health_score_service";
import { PlatformAudit } from "#services/platform/platform_audit";
import { invalidateTenantResolution } from "#services/platform/tenant_cache";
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

        /**
         * A host on the platform's own apexes is never a custom domain: `api.raayti.com` attached to a
         * shop would route the API's own Host to that tenant, and `<slug>.raayti.com` would take over
         * another shop's subdomain.
         */
        if (isPlatformManagedDomain(domain)) {
            return ctx.response.status(422).send({
                errors: [{ message: "Domain belongs to the platform", code: "E_DOMAIN_RESERVED", field: "domain" }],
            });
        }

        const clash = await admin().from("tenant_domains").where("domain", domain).first();
        if (clash) {
            return ctx.response
                .status(409)
                .send({ errors: [{ message: "Domain already attached", code: "E_DOMAIN_TAKEN", field: "domain" }] });
        }

        const now = DateTime.utc().toSQL()!;
        const rows = await admin()
            .table("tenant_domains")
            .insert({
                tenant_id: Number(tenant.id),
                domain,
                kind: "custom",
                is_primary: false,
                tls_status: "pending",
                created_at: now,
                updated_at: now,
            })
            .returning(["id"]);
        const created = await TenantDomain.query({ client: admin() }).where("id", Number(rows[0].id)).firstOrFail();
        await PlatformAudit.record(ctx, {
            action: "domain.attach",
            entityKind: "domain",
            entityId: Number(created.id),
            tenantId: Number(tenant.id),
            payload: { domain },
        });
        await invalidateTenantResolution();
        /** The shop answers on a new host: drop its storefront entries (canonical links carry the host). */
        await CacheInvalidation.tenantChanged(Number(tenant.id));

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
        if (domain.is_primary) {
            return ctx.response
                .status(409)
                .send({ errors: [{ message: "Can't detach the primary domain", code: "E_PRIMARY_DOMAIN" }] });
        }
        await admin().from("tenant_domains").where("id", ctx.params.domainId).delete();
        await PlatformAudit.record(ctx, {
            action: "domain.detach",
            entityKind: "domain",
            entityId: Number(domain.id),
            tenantId: Number(domain.tenant_id),
            payload: { domain: domain.domain },
        });
        await invalidateTenantResolution();
        await CacheInvalidation.tenantChanged(Number(domain.tenant_id));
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
            try {
                await withTimeout(new DomainProbeService().probeAndPersist(Number(existing.id)), probeLimits.hardTimeoutMs);
            } catch (error) {
                if (error instanceof ProbeTimeoutError) {
                    throw new PlatformError(504, "E_PROBE_TIMEOUT", "The domain check timed out. Try again shortly.");
                }
                throw error;
            }
        }
        if (existing.kind === "custom") await new HealthScoreService().recompute(Number(tenant.id));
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
