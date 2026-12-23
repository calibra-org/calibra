import app from "@adonisjs/core/services/app";
import db from "@adonisjs/lucid/services/db";

import { storefrontUrlForTenant } from "#services/platform/storefront_url";
import SettingsService from "#services/settings_service";
import { maybeTenantId } from "#services/tenant_context";
import env from "#start/env";

/**
 * Every URL the payment engine hands to a PSP or to the shopper, resolved per tenant:
 *
 * - **API base** (`payments.callback_base_url`) — origin the PSP calls back. Empty → the tenant's
 *   Raayti address over https in production, `http://<HOST>:<PORT>` of this process otherwise.
 * - **Return URLs** (`general.checkout_return_url_success|failed`) — where the shopper lands after
 *   the callback. Empty → `/checkout/{success,failed}` on the shop's main address in production; in
 *   dev/test the API's own Persian return pages under `/__mock/shop/checkout/*` (the storefront
 *   has no checkout pages yet), so the whole flow is clickable with only the API running.
 *
 * Callback and webhook URLs carry `?tenant=<slug>` so the tenant resolves even when the PSP calls
 * a shared host (see `paymentReturnTenantRef` in the tenant middleware).
 */
export class PaymentUrls {
    constructor(private readonly settings = new SettingsService()) {}

    async apiBase(): Promise<string> {
        const configured = await this.settings.get<string>("payments", "callback_base_url", "");
        if (typeof configured === "string" && configured.trim() !== "") return stripSlash(configured.trim());
        if (app.inProduction) {
            const domain = await this.primaryDomain();
            if (domain) return `https://${domain}`;
        }
        return localOrigin();
    }

    async callbackUrl(gatewayCode: string): Promise<string> {
        return this.withTenant(`${await this.apiBase()}/api/v1/payment/callback/${gatewayCode}`);
    }

    async webhookUrl(gatewayCode: string): Promise<string> {
        return this.withTenant(`${await this.apiBase()}/api/v1/payment/webhook/${gatewayCode}`);
    }

    async returnUrls(): Promise<{ success: string; failed: string }> {
        const success = await this.settings.get<string>("general", "checkout_return_url_success", "");
        const failed = await this.settings.get<string>("general", "checkout_return_url_failed", "");
        const fallback = await this.defaultReturnBase();
        return {
            success: nonEmpty(success) ?? `${fallback}/success`,
            failed: nonEmpty(failed) ?? `${fallback}/failed`,
        };
    }

    private async defaultReturnBase(): Promise<string> {
        if (app.inProduction) {
            const tenantId = maybeTenantId();
            const slug = await this.tenantSlug();
            if (tenantId !== null && slug) return `${await storefrontUrlForTenant(tenantId, slug)}/checkout`;
            return `${await this.apiBase()}/checkout`;
        }
        return `${await this.apiBase()}/__mock/shop/checkout`;
    }

    private async withTenant(url: string): Promise<string> {
        const slug = await this.tenantSlug();
        if (!slug) return url;
        const u = new URL(url);
        u.searchParams.set("tenant", slug);
        return u.toString();
    }

    private async tenantSlug(): Promise<string | null> {
        const tenantId = maybeTenantId();
        if (tenantId === null) return null;
        const row = await db.connection("postgres_admin").from("tenants").where("id", String(tenantId)).select("slug").first();
        return (row?.slug as string | undefined) ?? null;
    }

    private async primaryDomain(): Promise<string | null> {
        const tenantId = maybeTenantId();
        if (tenantId === null) return null;
        const row = await db
            .connection("postgres_admin")
            .from("tenant_domains")
            .where("tenant_id", String(tenantId))
            .orderByRaw("(kind = 'subdomain') DESC, is_primary DESC, id ASC")
            .select("domain")
            .first();
        return (row?.domain as string | undefined) ?? null;
    }
}

/** `http://<HOST>:<PORT>` of this process; `0.0.0.0` / `::` are rewritten to `localhost` so browsers can follow it. */
export function localOrigin(): string {
    const host = env.get("HOST");
    const safeHost = host === "0.0.0.0" || host === "::" || !host ? "localhost" : host;
    return `http://${safeHost}:${env.get("PORT")}`;
}

function stripSlash(url: string): string {
    return url.replace(/\/+$/, "");
}

function nonEmpty(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

export const paymentUrls = new PaymentUrls();
