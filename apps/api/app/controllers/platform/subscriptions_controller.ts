import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import vine from "@vinejs/vine";

import Subscription from "#models/subscription";
import { addDays, billingToday } from "#services/platform/billing_dates";
import { BillingSettingsService } from "#services/platform/billing_settings_service";
import { SubscriptionPresenter } from "#services/platform/subscription_presenter";
import { SubscriptionService } from "#services/platform/subscription_service";
import { platformSubscriptionsView } from "#table_views/platform/subscriptions";
import {
    cancelSubscriptionValidator,
    extendTrialValidator,
    reactivateSubscriptionValidator,
    updateSubscriptionValidator,
} from "#validators/platform/billing_validator";

const TABS = ["all", "trialing", "past_due", "trial_ending", "canceled"] as const;
type Tab = (typeof TABS)[number];

const subscriptionsListValidator = platformSubscriptionsView.compileStrict({
    extras: {
        q: vine.string().trim().maxLength(120).optional(),
        tab: vine.enum(TABS).optional(),
    },
});

function admin() {
    return db.connection("postgres_admin");
}

type Scoped = {
    whereIn: (column: string, values: any) => unknown;
    where: (column: string, op: any, value?: any) => unknown;
};

/** Only live (non-deleted) shops, optionally narrowed by a name / slug search. */
function scopeTenants(builder: Scoped, q: string | undefined) {
    builder.whereIn("tenant_id", (sub: any) => {
        sub.from("tenants").select("id").whereNull("deleted_at");
        if (q) sub.where((b: any) => b.whereILike("slug", `%${q}%`).orWhereILike("name", `%${q}%`));
    });
}

function applyTab(builder: Scoped, tab: Tab, today: string) {
    if (tab === "trialing" || tab === "past_due" || tab === "canceled") builder.where("status", tab);
    if (tab === "trial_ending") {
        builder.where("status", "trialing");
        builder.where("trial_ends_at", "<=", addDays(today, 7));
    }
}

/**
 * Subscriptions: the billing-hub list plus the per-shop read / edit / cancel / reactivate /
 * extend-trial endpoints. Thin — rules live in `SubscriptionService`; every mutation is audited.
 */
export default class PlatformSubscriptionsController {
    async index(ctx: HttpContext) {
        const parsed = await subscriptionsListValidator.validate(ctx.request.qs());
        const { q: rawQ, tab = "all" } = parsed as { q?: string; tab?: Tab };
        const q = rawQ?.trim() || undefined;
        const settings = await BillingSettingsService.get();
        const today = billingToday(settings.timezone);

        const builder = Subscription.query({ client: admin() });
        scopeTenants(builder, q);
        applyTab(builder, tab, today);
        const { data, meta } = await platformSubscriptionsView.run(builder, parsed);
        const items = await SubscriptionPresenter.list((data as Subscription[]).map((s) => Number(s.id)));

        const counts = await this.tabCounts(q, today);
        return { data: items, meta: { ...meta, tab_counts: counts.tabs, auto_invoice_off: counts.autoInvoiceOff } };
    }

    /** Tab counts honouring the search, plus how many live subscriptions still have auto-invoicing off. */
    private async tabCounts(q: string | undefined, today: string) {
        const query = admin().from("subscriptions");
        scopeTenants(query as unknown as Scoped, q);
        const row = await query
            .select(
                admin().raw("COUNT(*)::int AS all"),
                admin().raw("COUNT(*) FILTER (WHERE status = 'trialing')::int AS trialing"),
                admin().raw("COUNT(*) FILTER (WHERE status = 'past_due')::int AS past_due"),
                admin().raw("COUNT(*) FILTER (WHERE status = 'canceled')::int AS canceled"),
                admin().raw("COUNT(*) FILTER (WHERE status = 'trialing' AND trial_ends_at <= ?)::int AS trial_ending", [
                    addDays(today, 7),
                ]),
                admin().raw("COUNT(*) FILTER (WHERE status <> 'canceled' AND auto_invoice = false)::int AS auto_invoice_off"),
            )
            .first();
        return {
            tabs: {
                all: Number(row?.all ?? 0),
                trialing: Number(row?.trialing ?? 0),
                past_due: Number(row?.past_due ?? 0),
                trial_ending: Number(row?.trial_ending ?? 0),
                canceled: Number(row?.canceled ?? 0),
            },
            autoInvoiceOff: Number(row?.auto_invoice_off ?? 0),
        };
    }

    async show(ctx: HttpContext) {
        return { data: await SubscriptionPresenter.detail(Number(ctx.params.id)) };
    }

    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(updateSubscriptionValidator);
        const id = Number(ctx.params.id);
        const { hint } = await new SubscriptionService().update(ctx, id, payload);
        return { data: await SubscriptionPresenter.detail(id), hint };
    }

    async cancel(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(cancelSubscriptionValidator);
        const id = Number(ctx.params.id);
        await new SubscriptionService().cancel(ctx, id, payload);
        return { data: await SubscriptionPresenter.detail(id) };
    }

    async reactivate(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(reactivateSubscriptionValidator);
        const id = Number(ctx.params.id);
        await new SubscriptionService().reactivate(ctx, id, payload);
        return { data: await SubscriptionPresenter.detail(id) };
    }

    async extendTrial(ctx: HttpContext) {
        const { until } = await ctx.request.validateUsing(extendTrialValidator);
        const id = Number(ctx.params.id);
        await new SubscriptionService().extendTrial(ctx, id, until);
        return { data: await SubscriptionPresenter.detail(id) };
    }
}
