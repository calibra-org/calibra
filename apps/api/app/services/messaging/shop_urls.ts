import db from "@adonisjs/lucid/services/db";

import { adminShopUrl } from "#services/platform/admin_url";
import { shopUrlFor } from "#services/platform/shop_url";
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
 * Shopper-facing origin for links in emails, SMS and sales-invoice links: `STOREFRONT_URL_TEMPLATE`,
 * else `SHOP_URL_TEMPLATE` (`{slug}` substituted; the spin writes the second, so a local link opens
 * the local shop), else the shop's primary custom domain, else the platform subdomain on the
 * configured shop suffix (`shopUrlFor`).
 */
export async function storefrontUrlFor(shop: ShopIdentity): Promise<string> {
    const template = env.get("STOREFRONT_URL_TEMPLATE") || env.get("SHOP_URL_TEMPLATE");
    if (template) return template.replace("{slug}", shop.slug).replace(/\/+$/, "");
    const domain = await db
        .connection("postgres_admin")
        .from("tenant_domains")
        .where("tenant_id", shop.id)
        .where("is_primary", true)
        .select("domain")
        .first();
    if (domain?.domain) return `https://${String(domain.domain)}`;
    return shopUrlFor(shop.slug);
}

/** A page of the shop's admin on the single admin host (`/orders/12` → `<admin>/<slug>/orders/12`). */
export function adminPageFor(shop: ShopIdentity, path = ""): string {
    return adminShopUrl(shop.slug, path);
}
