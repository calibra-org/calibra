import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import vine from "@vinejs/vine";
import { DateTime } from "luxon";

import {
    AccountUnverified,
    localizedProvisioningMessage,
    PlanArchived,
    PlanNotFound,
    ProvisioningError,
} from "#exceptions/provisioning_errors";
import Plan from "#models/plan";
import Tenant from "#models/tenant";
import { CacheInvalidation } from "#services/cache_invalidation";
import { adminShopUrl } from "#services/platform/admin_url";
import { shopHostFor } from "#services/platform/domain_suffixes";
import FleetMetricsService from "#services/platform/fleet_metrics_service";
import { OwnerCredentialsService } from "#services/platform/owner_credentials_service";
import { PlatformAudit } from "#services/platform/platform_audit";
import { awaitingReviewSql, selfServeSql, SignupConsoleService } from "#services/platform/signup_console_service";
import { SubscriptionService } from "#services/platform/subscription_service";
import { invalidateTenantResolution } from "#services/platform/tenant_cache";
import { loadTenant } from "#services/platform/tenant_presenter";
import { TenantProvisioningService } from "#services/tenant_provisioning_service";
import { platformTenantsView } from "#table_views/platform/tenants";
import { toTenantDetail, toTenantListItem } from "#transformers/platform/tenant_transformer";
import { createTenantValidator, updateTenantValidator } from "#validators/platform/tenant_validator";

/** Suffix the auto-provisioned primary subdomain uses; also the CNAME target for custom domains. */

/**
 * The console's answer to a failed provisioning, unchanged since before the typed errors: a slug
 * that is taken, reserved or malformed is a 422 `E_PROVISION_FAILED` tagged `field: "slug"` so the
 * form shows it inline; an archived plan is the same 422 `E_PLAN_ARCHIVED` the pre-check sends; an
 * unknown plan or a missing owner contact is a 422 on its field. The message is localized by the
 * typed error's code. An untyped error keeps the old message match (422 for a refusal, 500 for the rest).
 */
function provisionFailure(ctx: HttpContext, err: unknown) {
    if (err instanceof AccountUnverified) {
        return ctx.response.status(409).send({
            errors: [{ message: localizedProvisioningMessage(ctx, err), code: err.code, field: err.field }],
        });
    }
    if (err instanceof PlanArchived) {
        return ctx.response.status(422).send({
            errors: [{ message: localizedProvisioningMessage(ctx, err), code: "E_PLAN_ARCHIVED", field: "plan_key" }],
        });
    }
    if (err instanceof ProvisioningError) {
        return ctx.response.status(422).send({
            errors: [{ message: localizedProvisioningMessage(ctx, err), code: "E_PROVISION_FAILED", field: err.field }],
        });
    }
    const message = err instanceof Error ? err.message : "Provisioning failed";
    /** An untyped database refusal (bad input syntax, a duplicate elsewhere) stays the 422 it always was. */
    const refused = /invalid|duplicate|unique/i.test(message);
    return ctx.response.status(refused ? 422 : 500).send({ errors: [{ message, code: "E_PROVISION_FAILED" }] });
}

/**
 * Lifecycle tabs. `live` (the default) hides archived shops; `all` includes them. `review` is the
 * signup review queue: self-serve shops still held in maintenance with `attributes.pause.reason =
 * signup_review` (approve = maintenance off, reject = archive, both through the lifecycle endpoints).
 */
const TABS = ["live", "active", "suspended", "archived", "all", "review"] as const;
type Tab = (typeof TABS)[number];

/** Free-text `q` search across slug + name and the lifecycle `tab`, layered on the TableView grammar (strict mode). */
const tenantsListValidator = platformTenantsView.compileStrict({
    extras: {
        q: vine.string().trim().maxLength(120).optional(),
        tab: vine.enum(TABS).optional(),
        /** Billing quick filters: anything overdue, or flagged "due for suspension". */
        billing: vine.enum(["overdue", "flagged"] as const).optional(),
        /** Where the shop came from: self-serve signup (`attributes.signup`) or the console. */
        source: vine.enum(["self_serve", "console"] as const).optional(),
        /** Health band; `unknown` also matches shops never scored (`health_band IS NULL`). */
        health: vine.enum(["healthy", "warning", "critical", "unknown"] as const).optional(),
    },
});

function applyTab(
    builder: {
        whereIn: (c: string, v: string[]) => unknown;
        where: (c: string, v: string) => unknown;
        whereRaw: (sql: string) => unknown;
    },
    tab: Tab,
) {
    if (tab === "live") {
        builder.whereIn("status", ["active", "suspended"]);
    } else if (tab === "review") {
        builder.where("status", "active");
        builder.whereRaw(awaitingReviewSql());
    } else if (tab !== "all") {
        builder.where("status", tab);
    }
}

function applySource(builder: { whereRaw: (sql: string) => unknown }, source: "self_serve" | "console" | undefined) {
    if (source === "self_serve") builder.whereRaw(selfServeSql());
    if (source === "console") builder.whereRaw(`NOT (${selfServeSql()})`);
}

function admin() {
    return db.connection("postgres_admin");
}

function primaryDomainOf(tenant: Tenant): string | null {
    const primary = tenant.domains.find((d) => d.isPrimary) ?? tenant.domains[0];
    return primary ? String(primary.domain) : null;
}

/**
 * Control-plane CRUD over the tenant fleet. Global (RULE A) — every query runs on the
 * `postgres_admin` (BYPASSRLS) connection and reads across all tenants. Provisioning wraps the one
 * `TenantProvisioningService` (RULE B); there is no duplicate creation path. Guarded by `platformAuth`.
 */
export default class PlatformTenantsController {
    /** Paginated fleet list with per-tenant headline KPIs (orders/revenue 30d + storage). */
    async index(ctx: HttpContext) {
        const parsed = await tenantsListValidator.validate(ctx.request.qs());
        const {
            q: rawQ,
            tab = "live",
            billing,
            health,
            source,
        } = parsed as {
            q?: string;
            tab?: Tab;
            billing?: "overdue" | "flagged";
            health?: string;
            source?: "self_serve" | "console";
        };
        const q = rawQ?.trim();

        const builder = Tenant.query({ client: admin() }).whereNull("deleted_at").preload("plan").preload("domains");
        if (q) {
            builder.where((b) => b.whereILike("slug", `%${q}%`).orWhereILike("name", `%${q}%`));
        }
        applyTab(builder, tab);
        applySource(builder, source);
        if (billing === "overdue") builder.whereNotNull("billing_overdue_since");
        if (billing === "flagged") builder.whereNotNull("billing_flagged_at");
        if (health === "unknown") builder.where((b) => b.whereNull("health_band").orWhere("health_band", "unknown"));
        else if (health) builder.where("health_band", health);

        const { data, meta } = await platformTenantsView.run(builder, parsed);
        const tabCounts = await this.tabCounts(q, source);
        const tenants = data as Tenant[];
        const kpis = await new FleetMetricsService().headlineKpis(tenants.map((t) => Number(t.id)));
        const subs = await this.subscriptionSummaries(tenants.map((t) => Number(t.id)));

        const items = tenants.map((t) =>
            toTenantListItem(
                t,
                primaryDomainOf(t),
                kpis.get(Number(t.id)) ?? { orders: 0, revenue: 0, storageBytes: 0, spark: [] },
                subs.get(Number(t.id)) ?? null,
            ),
        );
        return { data: items, meta: { ...meta, tab_counts: tabCounts } };
    }

    /** `{ status, billing_cycle }` per shop for the fleet rows (one query). */
    private async subscriptionSummaries(ids: number[]) {
        const map = new Map<number, { status: string; billing_cycle: string }>();
        if (ids.length === 0) return map;
        const rows = await admin().from("subscriptions").whereIn("tenant_id", ids).select("tenant_id", "status", "billing_cycle");
        for (const row of rows) map.set(Number(row.tenant_id), { status: row.status, billing_cycle: row.billing_cycle });
        return map;
    }

    /** Per-tab counts for the lifecycle tabs, honouring the free-text search (one grouped query). */
    private async tabCounts(q: string | undefined, source: "self_serve" | "console" | undefined): Promise<Record<Tab, number>> {
        const query = admin()
            .from("tenants")
            .whereNull("deleted_at")
            .groupBy("status")
            .select("status")
            .count("* as n")
            .select(admin().raw(`COUNT(*) FILTER (WHERE ${awaitingReviewSql()})::int AS review`));
        if (q) query.where((b) => b.whereILike("slug", `%${q}%`).orWhereILike("name", `%${q}%`));
        applySource(query, source);
        const rows = (await query) as Array<{ status: string; n: string | number; review: number }>;
        const by = (s: string) => Number(rows.find((r) => r.status === s)?.n ?? 0);
        const active = by("active");
        const suspended = by("suspended");
        const archived = by("archived");
        const review = Number(rows.find((r) => r.status === "active")?.review ?? 0);
        return { live: active + suspended, active, suspended, archived, all: active + suspended + archived, review };
    }

    /** `GET /tenants/:id/signup` — the self-serve signup card; 404 `E_NOT_SELF_SERVE` for a console shop. */
    async signup(ctx: HttpContext) {
        const detail = await SignupConsoleService.detail(Number(ctx.params.id));
        if (!detail) {
            return ctx.response
                .status(404)
                .send({ errors: [{ message: "This shop was not created by self-serve signup", code: "E_NOT_SELF_SERVE" }] });
        }
        return { data: detail };
    }

    /** Tenant detail: profile, domains, plan + limits vs current usage. */
    async show(ctx: HttpContext) {
        const tenant = await loadTenant(ctx.params.id);
        if (!tenant) {
            return ctx.response.status(404).send({ errors: [{ message: "Tenant not found", code: "E_TENANT_NOT_FOUND" }] });
        }
        const usage = await new FleetMetricsService().tenantUsageCounters(Number(tenant.id));
        return { data: toTenantDetail(tenant, tenant.domains, usage) };
    }

    /** Provision a new shop (wraps `TenantProvisioningService`). Returns the tenant + its shop URL. */
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(createTenantValidator);
        if (!payload.owner_email && !payload.owner_phone) {
            return ctx.response.status(422).send({
                errors: [{ message: "Provide an owner email or phone", code: "E_OWNER_REQUIRED", field: "owner_email" }],
            });
        }

        const plan = await Plan.query({ client: admin() }).where("key", payload.plan_key).first();
        if (plan?.archivedAt) {
            return ctx.response.status(422).send({
                errors: [
                    {
                        message: localizedProvisioningMessage(ctx, new PlanArchived(payload.plan_key)),
                        code: "E_PLAN_ARCHIVED",
                        field: "plan_key",
                    },
                ],
            });
        }

        let result: {
            id: number;
            slug: string;
            accountCreated: boolean;
            generatedPassword: string | null;
            setupInvoiceId: number | null;
        };
        try {
            result = await new TenantProvisioningService().provision({
                slug: payload.slug,
                name: payload.name,
                planKey: payload.plan_key,
                currencyCode: payload.currency_code,
                primaryLocale: payload.primary_locale,
                templateKey: payload.template_key,
                ownerEmail: payload.owner_email ?? null,
                ownerPhone: payload.owner_phone ?? null,
                billing: {
                    billingCycle: payload.billing_cycle,
                    trialDays: payload.trial_days,
                    priceOverride: payload.price_override ?? null,
                    billingEmail: payload.billing_email ?? undefined,
                    billingName: payload.billing_name ?? null,
                    billingPhone: payload.billing_phone ?? null,
                    setupFee: payload.setup_fee,
                },
            });
        } catch (err) {
            return provisionFailure(ctx, err);
        }

        const tenant = await loadTenant(result.id);
        if (!tenant) {
            return ctx.response
                .status(500)
                .send({ errors: [{ message: "Tenant vanished after provisioning", code: "E_PROVISION_FAILED" }] });
        }
        const usage = await new FleetMetricsService().tenantUsageCounters(Number(tenant.id));
        const { owner_email: ownerEmail, owner_phone: ownerPhone, billing_email: billingEmail, ...auditable } = payload;
        await PlatformAudit.record(ctx, {
            action: "tenant.provision",
            entityKind: "tenant",
            entityId: result.id,
            tenantId: result.id,
            payload: {
                ...auditable,
                owner_email_set: Boolean(ownerEmail),
                owner_phone_set: Boolean(ownerPhone),
                billing_email_set: Boolean(billingEmail),
            },
        });

        /**
         * Owner hand-off: a new account's generated password goes back exactly once in this response
         * (never logged, never stored in plaintext); an attached existing account gets none. The
         * invite is best-effort — a mail hiccup or the hourly
         * cap must not fail a provisioning that already committed.
         */
        const credentials = new OwnerCredentialsService();
        let inviteSent = false;
        if (result.accountCreated && payload.owner_email && payload.send_invite !== false) {
            try {
                inviteSent = (await credentials.sendInvite(result.id)).sent;
            } catch {
                inviteSent = false;
            }
        }

        ctx.response.status(201);
        return {
            data: {
                ...toTenantDetail(tenant, tenant.domains, usage),
                shop_url: `https://${shopHostFor(result.slug)}`,
                admin_url: adminShopUrl(result.slug),
                setup_invoice: await this.setupInvoiceSummary(result.setupInvoiceId),
                owner_credentials: result.generatedPassword
                    ? {
                          login: (payload.owner_email ?? payload.owner_phone) as string,
                          temporary_password: result.generatedPassword,
                          admin_url: adminShopUrl(result.slug),
                          invite_sent: inviteSent,
                      }
                    : null,
            },
        };
    }

    /** `{ id, number, total }` of the setup invoice issued at provisioning, or null. */
    private async setupInvoiceSummary(id: number | null) {
        if (id === null) return null;
        const row = await admin().from("invoices").where("id", id).select("id", "number", "total").first();
        return row ? { id: Number(row.id), number: String(row.number), total: Number(row.total) } : null;
    }

    /** Update a shop's name / plan / template / currency. Lifecycle changes use `PlatformLifecycleController`. */
    async update(ctx: HttpContext) {
        /** Lifecycle moved to dedicated, reason-carrying endpoints — refuse the old `status` field loudly. */
        if (ctx.request.input("status") !== undefined) {
            return ctx.response.status(422).send({
                errors: [
                    {
                        message: "Change status through /suspend, /restore, /archive or /unarchive",
                        code: "E_USE_LIFECYCLE_ENDPOINT",
                        field: "status",
                    },
                ],
            });
        }
        const payload = await ctx.request.validateUsing(updateTenantValidator);
        const tenant = await loadTenant(ctx.params.id);
        if (!tenant) {
            return ctx.response.status(404).send({ errors: [{ message: "Tenant not found", code: "E_TENANT_NOT_FOUND" }] });
        }

        const patch: Record<string, unknown> = { updated_at: DateTime.utc().toSQL()! };
        if (payload.name !== undefined) patch.name = payload.name;
        if (payload.template_key !== undefined) patch.template_key = payload.template_key;
        if (payload.currency_code !== undefined) patch.currency_code = payload.currency_code;
        /**
         * A plan change is a subscription change applied now — `SubscriptionService` keeps
         * `subscriptions.plan_id` and `tenants.plan_id` / `db_tier` in sync and logs the event.
         */
        if (payload.plan_key !== undefined) {
            const plan = await Plan.query({ client: admin() }).where("key", payload.plan_key).first();
            if (!plan) {
                return ctx.response.status(422).send({
                    errors: [
                        {
                            message: localizedProvisioningMessage(ctx, new PlanNotFound(payload.plan_key)),
                            code: "E_PLAN_NOT_FOUND",
                            field: "plan_key",
                        },
                    ],
                });
            }
            if (plan.archivedAt && Number(plan.id) !== Number(tenant.planId)) {
                return ctx.response.status(422).send({
                    errors: [
                        {
                            message: localizedProvisioningMessage(ctx, new PlanArchived(payload.plan_key)),
                            code: "E_PLAN_ARCHIVED",
                            field: "plan_key",
                        },
                    ],
                });
            }
            await new SubscriptionService().update(ctx, Number(tenant.id), { plan_id: Number(plan.id), effective: "now" });
        }

        await admin().transaction(async (trx) => {
            await trx.from("tenants").where("id", Number(tenant.id)).update(patch);
            await PlatformAudit.record(
                ctx,
                {
                    action: "tenant.update",
                    entityKind: "tenant",
                    entityId: Number(tenant.id),
                    tenantId: Number(tenant.id),
                    payload,
                },
                trx,
            );
        });
        await invalidateTenantResolution();
        /** Template, name and currency_code reach the shop's public payloads (profile, money format). */
        await CacheInvalidation.tenantChanged(Number(tenant.id));

        const fresh = await loadTenant(ctx.params.id);
        const usage = await new FleetMetricsService().tenantUsageCounters(Number(tenant.id));
        return { data: toTenantDetail(fresh!, fresh!.domains, usage) };
    }
}
