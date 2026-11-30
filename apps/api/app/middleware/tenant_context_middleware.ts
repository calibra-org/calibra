import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";
import db from "@adonisjs/lucid/services/db";
import { performance } from "node:perf_hooks";

import { resolveTenantConnection } from "#config/database";
import { tenantRequestStats } from "#services/platform/tenant_request_stats";
import { runWithTenant } from "#services/tenant_context";
import { type ResolvedTenant, resolveTenantByHost, resolveTenantByRef } from "#services/tenant_resolver";

/**
 * Establishes per-request tenant context — the load-bearing seam for the whole platform. Mounted at
 * the server level (after locale detection, before metrics) so it wraps every matched + unmatched
 * request.
 *
 * Resolution order: the `X-Calibra-Tenant` header (id or slug, set by the web/admin BFFs) first, then
 * the request Host → `tenant_domains`. Platform (`/api/v1/platform/*`) and infra (`/health*`,
 * `/metrics`, `/internal/*`) routes are global and skip resolution entirely.
 *
 * When a tenant resolves, the middleware opens a transaction on the tenant's connection, sets the
 * `app.current_tenant` GUC transaction-locally (`set_config(..., true)` ≡ `SET LOCAL`, safe under
 * PgBouncer transaction pooling), and runs the rest of the request inside `runWithTenant`. Commit on
 * success, rollback on error.
 *
 * Resolution outcomes:
 *  - tenant indicated (header) but not found → **404** (no silent fallthrough to another tenant).
 *  - tenant resolved but `status != active` → **503** (`reason: suspended | archived`); an active shop
 *    in maintenance mode → **503** `reason: maintenance` (+ `Retry-After`) except on the admin /
 *    auth / uploads paths (see {@link unavailableReason}).
 *  - no tenant indicated at all (e.g. a direct, un-tenanted dev/test call) → proceed WITHOUT context.
 *    Such a request runs on the default `calibra_app` connection with no GUC, so fail-closed RLS
 *    returns zero rows for any per-tenant table — never another tenant's data.
 */
/** Paths that keep working during maintenance so owners can operate the shop and sign in. */
const MAINTENANCE_PASS_THROUGH = ["/api/v1/admin", "/api/v1/auth", "/uploads"];

/**
 * Why a resolved tenant can't serve this request, or `null` when it can. Suspended / archived shops
 * are closed everywhere; an active shop in maintenance mode stays open for the admin, auth, and
 * uploads paths only. The 503 keeps `code: E_TENANT_UNAVAILABLE` for existing clients and adds the
 * `reason`.
 */
export function unavailableReason(
    tenant: Pick<ResolvedTenant, "status" | "maintenanceMode">,
    path: string,
): "suspended" | "archived" | "maintenance" | null {
    if (tenant.status === "suspended") return "suspended";
    if (tenant.status !== "active") return "archived";
    if (tenant.maintenanceMode && !MAINTENANCE_PASS_THROUGH.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
        return "maintenance";
    }
    return null;
}

/**
 * PSPs send the shopper's browser (and their server-to-server notifications) back to a URL we
 * minted, with no way to add our tenant header. The payment engine therefore appends
 * `?tenant=<slug>` to the callback/webhook URLs it hands the PSP, and only on those two path
 * families is the query accepted as a tenant indicator. Security-neutral: the header it stands in
 * for is equally client-controlled, and the handlers only act on an authority that exists in that
 * tenant.
 */
export function paymentReturnTenantRef(path: string, qs: Record<string, unknown>): string | undefined {
    if (!path.startsWith("/api/v1/payment/callback/") && !path.startsWith("/api/v1/payment/webhook/")) return undefined;
    const ref = qs.tenant;
    return typeof ref === "string" && /^[a-z0-9-]{1,64}$/i.test(ref) ? ref : undefined;
}

export default class TenantContextMiddleware {
    async handle(ctx: HttpContext, next: NextFn) {
        const startedAt = performance.now();
        const path = ctx.request.url();
        if (
            path.startsWith("/api/v1/platform") ||
            path.startsWith("/health") ||
            path === "/metrics" ||
            path.startsWith("/api/v1/webhooks/sms/") ||
            path.startsWith("/__mock/") ||
            path.startsWith("/internal/")
        ) {
            return next();
        }

        const headerRef = ctx.request.header("X-Calibra-Tenant")?.trim() || paymentReturnTenantRef(path, ctx.request.qs());
        let tenant: ResolvedTenant | null = null;

        if (headerRef) {
            tenant = await resolveTenantByRef(headerRef);
            if (!tenant) {
                return ctx.response.status(404).send({ errors: [{ message: "Tenant not found", code: "E_TENANT_NOT_FOUND" }] });
            }
        } else {
            const host = ctx.request.header("Host")?.split(":")[0];
            if (host) {
                tenant = await resolveTenantByHost(host);
            }
        }

        if (!tenant) {
            return next();
        }

        const gate = unavailableReason(tenant, path);
        if (gate !== null) {
            if (gate === "maintenance" && tenant.maintenanceUntil) {
                const seconds = Math.ceil((new Date(tenant.maintenanceUntil).getTime() - Date.now()) / 1000);
                if (seconds > 0) ctx.response.header("Retry-After", String(seconds));
            }
            return ctx.response.status(503).send({
                errors: [
                    {
                        message: "This shop is currently unavailable",
                        code: "E_TENANT_UNAVAILABLE",
                        reason: gate,
                        ...(gate === "maintenance" && tenant.maintenanceMessage
                            ? { maintenance_message: tenant.maintenanceMessage }
                            : {}),
                    },
                ],
            });
        }

        const trx = await db.connection(resolveTenantConnection(tenant)).transaction();
        try {
            await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenant.id)]);
            await runWithTenant(BigInt(tenant.id), trx, () => next());
        } catch (error) {
            /**
             * Defensive: AdonisJS catches handler errors at the server level and renders them, so
             * `next()` usually resolves even on failure (the response status is the real signal —
             * see below). This catch only fires for errors thrown by the middleware itself.
             */
            if (!trx.isCompleted) {
                await trx.rollback();
            }
            throw error;
        }

        /**
         * Commit only on success. Because the framework swallows handler exceptions into a rendered
         * error response, a thrown handler leaves `next()` resolved — so the response status is the
         * authoritative commit/rollback signal. Any 4xx/5xx rolls back the per-request transaction,
         * guaranteeing a failed request never persists a partial write.
         */
        tenantRequestStats.record(Number(tenant.id), ctx.response.getStatus(), path, new Date(), performance.now() - startedAt);
        if (trx.isCompleted) {
            return;
        }
        if (ctx.response.getStatus() >= 400) {
            await trx.rollback();
        } else {
            await trx.commit();
        }
    }
}
