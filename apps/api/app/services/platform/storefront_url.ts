import db from "@adonisjs/lucid/services/db";

import { shopHostFor } from "#services/platform/domain_suffixes";
import env from "#start/env";

/** The `tenant_domains` columns the live-storefront resolution reads. */
export interface StorefrontDomainRow {
    domain: string;
    kind: string;
    isPrimary: boolean;
    tlsStatus: string;
}

export interface StorefrontUrlInput {
    slug: string;
    domains: readonly StorefrontDomainRow[];
    /** `SHOP_URL_TEMPLATE` (`{slug}` substituted) — set by the spin, where the real hosts don't resolve. */
    template?: string | null;
}

/** A custom domain shoppers can actually reach: its certificate is issued and live at the edge. */
function isLiveCustom(row: StorefrontDomainRow): boolean {
    return row.kind === "custom" && row.tlsStatus === "active";
}

/**
 * The origin (no trailing slash) a shop's storefront answers on right now, in order:
 *
 * 1. `SHOP_URL_TEMPLATE` when set — dev / spin hosts, the same URL the Composer handoff opens.
 * 2. A live custom domain (TLS active), the primary one first — the brand's own address.
 * 3. The primary subdomain row, else the conventional `<slug>.<SHOP_DOMAIN_SUFFIX>` host.
 *
 * A custom domain whose DNS or certificate is still pending is skipped: linking to it would open a
 * broken page, while the platform subdomain always serves the shop.
 */
export function resolveStorefrontUrl({ slug, domains, template }: StorefrontUrlInput): string {
    if (template) return template.replace("{slug}", slug).replace(/\/+$/, "");
    const custom = domains.filter(isLiveCustom).toSorted((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
    const host =
        custom[0]?.domain ??
        domains.find((row) => row.kind === "subdomain" && row.isPrimary)?.domain ??
        domains.find((row) => row.kind === "subdomain")?.domain ??
        shopHostFor(slug);
    return `https://${host.toLowerCase()}`;
}

/** {@link resolveStorefrontUrl} for one tenant, reading its domains on the control-plane connection. */
export async function storefrontUrlForTenant(tenantId: bigint | number, slug: string): Promise<string> {
    const rows = await db
        .connection("postgres_admin")
        .from("tenant_domains")
        .where("tenant_id", Number(tenantId))
        .orderBy("id", "asc")
        .select("domain", "kind", "is_primary", "tls_status");
    return resolveStorefrontUrl({
        slug,
        template: env.get("SHOP_URL_TEMPLATE"),
        domains: rows.map((row) => ({
            domain: String(row.domain),
            kind: String(row.kind),
            isPrimary: Boolean(row.is_primary),
            tlsStatus: String(row.tls_status),
        })),
    });
}
