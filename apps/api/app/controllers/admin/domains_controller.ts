import type { HttpContext } from "@adonisjs/core/http";

import { PlatformError } from "#exceptions/platform_error";
import { recordAudit } from "#services/admin_audit_log_service";
import { cnameTargetFor, serverAddress } from "#services/platform/domain_probe_service";
import {
    attachDomain,
    detachDomain,
    type DomainRow,
    domainsOf,
    makeMainDomain,
    MAX_CUSTOM_DOMAINS,
    normalizeDomainInput,
    recheckDomain,
    recordFor,
} from "#services/platform/shop_domains";
import { resolveStorefrontUrl } from "#services/platform/storefront_url";
import { currentTenantId } from "#services/tenant_context";
import { attachShopDomainValidator } from "#validators/admin/domain_validator";

function iso(value: Date | string | null): string | null {
    return value === null ? null : new Date(value).toISOString();
}

/** One state for the merchant: `connected`, waiting for `dns`, waiting for its `certificate`, or `broken` after it worked. */
function stateOf(row: DomainRow): "connected" | "dns" | "certificate" | "broken" {
    if (row.kind === "subdomain" || row.tls_status === "active") return "connected";
    if (row.tls_status === "failed" && row.verified_at !== null) return "broken";
    return row.dns_status === "ok" ? "certificate" : "dns";
}

/** Settings → Domains: the shop connects its own domains, with no operator in between (`domains.manage`). */
export default class AdminDomainsController {
    /** `GET /api/v1/admin/domains`: every address of the shop, with the DNS record each custom one needs. */
    async index() {
        return { data: await this.payload() };
    }

    /** `POST /api/v1/admin/domains`: 422 `E_DOMAIN_INVALID` / `_RESERVED` / `_LIMIT`, 409 `E_DOMAIN_ADDED` / `_TAKEN`. */
    async store(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(attachShopDomainValidator);
        const domain = normalizeDomainInput(body.domain);
        if (domain === null) throw new PlatformError(422, "E_DOMAIN_INVALID", "Not a domain name", { field: "domain" });
        const row = await attachDomain(Number(currentTenantId()), domain, { selfServe: true });
        await this.audit(ctx, "domain.attach", row);
        ctx.response.status(201);
        return { data: await this.payload() };
    }

    /** `POST /api/v1/admin/domains/:id/check`: looks at DNS and the certificate now. */
    async check(ctx: HttpContext) {
        await recheckDomain(Number(currentTenantId()), ctx.params.id);
        return { data: await this.payload() };
    }

    /** `POST /api/v1/admin/domains/:id/main`: links to the shop use this domain. A repeat changes nothing. */
    async main(ctx: HttpContext) {
        const { row, changed } = await makeMainDomain(Number(currentTenantId()), ctx.params.id);
        if (changed) await this.audit(ctx, "domain.main", row);
        return { data: await this.payload() };
    }

    /** `DELETE /api/v1/admin/domains/:id`. */
    async destroy(ctx: HttpContext) {
        const row = await detachDomain(Number(currentTenantId()), ctx.params.id);
        await this.audit(ctx, "domain.detach", row);
        return { data: await this.payload() };
    }

    private async audit(ctx: HttpContext, action: string, row: DomainRow): Promise<void> {
        await recordAudit({ ctx, action, entityKind: "domain", entityId: Number(row.id), payload: { domain: row.domain } });
    }

    private async payload() {
        const tenantId = Number(currentTenantId());
        const [rows, target] = await Promise.all([domainsOf(tenantId), cnameTargetFor(tenantId)]);
        const needsAddress = rows.some((row) => row.kind === "custom" && recordFor(row.domain, target, null).type === "A");
        const address = needsAddress ? await serverAddress(target) : null;
        const main = new URL(
            resolveStorefrontUrl({
                slug: target.split(".")[0]!,
                domains: rows.map((row) => ({
                    domain: row.domain,
                    kind: row.kind,
                    isPrimary: row.is_primary,
                    tlsStatus: row.tls_status,
                })),
            }),
        ).host;
        return {
            max_custom: MAX_CUSTOM_DOMAINS,
            domains: rows.map((row) => ({
                id: Number(row.id),
                domain: row.domain,
                kind: row.kind,
                state: stateOf(row),
                is_main: row.domain.toLowerCase() === main,
                record: row.kind === "custom" ? recordFor(row.domain, target, address) : null,
                last_checked_at: iso(row.last_checked_at),
            })),
        };
    }
}
