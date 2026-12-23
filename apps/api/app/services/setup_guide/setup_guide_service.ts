import type { HttpContext } from "@adonisjs/core/http";

import { can } from "#authz/capabilities";
import { impersonationOf } from "#services/auth/impersonation";
import { paymentAdapterRegistry } from "#services/payment_adapter_registry";
import { shopSubscription } from "#services/platform/shop_subscription";
import { SampleDataService } from "#services/samples/sample_data_service";
import { notSampleRecordSql } from "#services/samples/sample_kinds";
import SettingsService from "#services/settings_service";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/** Kept out of `SETTINGS_GROUPS`: nobody edits it on a settings page. */
const SETTINGS_GROUP = "setup_guide";
const DISMISSED_KEY = "dismissed";

const settings = new SettingsService();

export type SetupStepKey = "product" | "design" | "shipping" | "payment" | "account";

export interface SetupGuide {
    dismissed: boolean;
    complete: boolean;
    steps: Array<{ key: SetupStepKey; done: boolean }>;
    samples: { state: string; products: number; orders: number };
    storefront: { paused_reason: string | null };
    trial_ends_at: string | null;
}

/** A product of the shop's own: anything but an untouched sample. */
async function hasOwnProduct(): Promise<boolean> {
    const row = await currentTrx()
        .from("products as p")
        .where("p.tenant_id", String(currentTenantId()))
        .whereNull("p.deleted_at")
        .whereRaw(notSampleRecordSql("product", "p"))
        .select("p.id")
        .first();
    return Boolean(row);
}

/** The shop's look was published once. The home a new shop starts with is computed and never counts. */
async function hasPublishedDesign(): Promise<boolean> {
    const row = await currentTrx()
        .from("storefront_designs")
        .where("tenant_id", String(currentTenantId()))
        .whereNotNull("published_version_id")
        .select("id")
        .first();
    return Boolean(row);
}

/**
 * Somebody set a price, even zero, or the amount free delivery starts at: a new shop's method has
 * neither, and delivers for free by accident.
 */
async function hasShippingPrice(): Promise<boolean> {
    const row = await currentTrx()
        .from("shipping_zone_methods")
        .where("tenant_id", String(currentTenantId()))
        .where("enabled", true)
        .whereRaw("coalesce(nullif(settings->>'cost', ''), nullif(settings->>'min_amount', '')) IS NOT NULL")
        .select("id")
        .first();
    return Boolean(row);
}

/**
 * A real online gateway is on, with everything it needs filled in. Cash on delivery and bank transfer
 * are not online payment, and a test gateway takes no money.
 */
async function hasOnlinePayment(): Promise<boolean> {
    const rows = (await currentTrx()
        .from("payment_gateways")
        .where("tenant_id", String(currentTenantId()))
        .where("enabled", true)
        .select("code", "settings")) as Array<{ code: string; settings: Record<string, unknown> | null }>;
    return rows.some(({ code, settings: values }) => {
        if (!paymentAdapterRegistry.has(code) || paymentAdapterRegistry.implementationStatus(code) !== "live") return false;
        const provider = paymentAdapterRegistry.get(code).provider;
        if (!provider || provider.devOnly) return false;
        return provider.settings.every((field) => {
            const value = values?.[field.key] ?? field.default;
            return !field.required || (value !== undefined && value !== null && String(value).trim() !== "");
        });
    });
}

/** The caller's account has an email it proved: with it a lost phone number is not a lost shop. */
async function hasVerifiedEmail(accountId: bigint | number | null): Promise<boolean> {
    if (accountId === null) return false;
    const row = await currentTrx()
        .from("accounts")
        .where("id", String(accountId))
        .whereNotNull("email")
        .whereNotNull("email_verified_at")
        .select("id")
        .first();
    return Boolean(row);
}

/**
 * The first steps of a new shop, for the card on top of the dashboard. Every step is read from what the
 * shop really has, so it ticks (and unticks) by itself; only "hide" is stored.
 */
export const SetupGuideService = {
    /** The guide as the calling member sees it: only the steps they may act on. */
    async read(ctx: HttpContext): Promise<SetupGuide> {
        const user = ctx.auth.getUserOrFail();
        const wanted: Array<{ key: SetupStepKey; done: () => Promise<boolean> }> = [];
        if (can(user.role, "catalog.manage")) wanted.push({ key: "product", done: hasOwnProduct });
        if (can(user.role, "design.manage")) wanted.push({ key: "design", done: hasPublishedDesign });
        if (can(user.role, "settings.manage")) wanted.push({ key: "shipping", done: hasShippingPrice });
        if (can(user.role, "payments.manage")) wanted.push({ key: "payment", done: hasOnlinePayment });
        /** An operator signed in as the owner cannot secure somebody else's account. */
        if (user.role === "owner" && impersonationOf(user.currentAccessToken) === null) {
            wanted.push({ key: "account", done: () => hasVerifiedEmail(user.accountId) });
        }
        const steps: SetupGuide["steps"] = [];
        for (const { key, done } of wanted) steps.push({ key, done: await done() });

        const samples = await SampleDataService.status();
        const subscription = await shopSubscription(currentTenantId());
        return {
            dismissed: await this.dismissed(),
            complete: steps.every((step) => step.done),
            steps,
            samples: { state: samples.state, products: samples.products, orders: samples.orders },
            storefront: { paused_reason: subscription.paused_reason },
            trial_ends_at: subscription.status === "trialing" ? subscription.trial_ends_at : null,
        };
    },

    async dismissed(): Promise<boolean> {
        return (await settings.get<unknown>(SETTINGS_GROUP, DISMISSED_KEY, false)) === true;
    },

    /** Hides the guide for the whole shop, or brings it back. The same value again writes nothing. */
    async setDismissed(dismissed: boolean): Promise<void> {
        if ((await this.dismissed()) === dismissed) return;
        await settings.set(SETTINGS_GROUP, DISMISSED_KEY, dismissed, "boolean");
    },
};
