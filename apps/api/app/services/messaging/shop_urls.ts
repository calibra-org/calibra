import db from "@adonisjs/lucid/services/db";

import { adminShopUrl } from "#services/platform/admin_url";
import env from "#start/env";

export interface ShopIdentity {
    id: number;
    slug: string;
    name: string;
    primaryLocale: string;
}

/** Control-plane read of the shop's name/slug/locale (global `tenants` table, admin connection). */
export async function shopIdentity(tenantId: bigint | number): Promise<ShopIdentity> {
    const row = await db
        .connection("postgres_admin")
        .from("tenants")
        .where("id", Number(tenantId))
        .select("id", "slug", "name", "primary_locale")
        .first();
    return {
        id: Number(tenantId),
        slug: String(row?.slug ?? "shop"),
        name: String(row?.name ?? "Raayti"),
        primaryLocale: String(row?.primary_locale ?? "fa"),
    };
}

/**
 * Shopper-facing origin for links in emails: `STOREFRONT_URL_TEMPLATE` (`{slug}` substituted) when
 * set (dev/spin), else the shop's primary custom domain, else the platform subdomain.
 */
export async function storefrontUrlFor(shop: ShopIdentity): Promise<string> {
    const template = env.get("STOREFRONT_URL_TEMPLATE");
    if (template) return template.replace("{slug}", shop.slug).replace(/\/+$/, "");
    const domain = await db
        .connection("postgres_admin")
        .from("tenant_domains")
        .where("tenant_id", shop.id)
        .where("is_primary", true)
        .select("domain")
        .first();
    if (domain?.domain) return `https://${String(domain.domain)}`;
    return `https://${shop.slug}.raayti.com`;
}

/** A page of the shop's admin on the single admin host (`/orders/12` → `<admin>/<slug>/orders/12`). */
export function adminPageFor(shop: ShopIdentity, path = ""): string {
    return adminShopUrl(shop.slug, path);
}
