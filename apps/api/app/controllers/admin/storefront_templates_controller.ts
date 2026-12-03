import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";
import { DateTime } from "luxon";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import { recordAudit } from "#services/admin_audit_log_service";
import { afterCommit, CacheInvalidation } from "#services/cache_invalidation";
import { storefrontUrlForTenant } from "#services/platform/storefront_url";
import { invalidateTenantResolution } from "#services/platform/tenant_cache";
import {
    availableTemplateKeys,
    type StorefrontTemplateEntry,
    storefrontTemplates,
    templatePreviewAllowed,
} from "#services/storefront_templates";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { toAdminStorefrontTemplates } from "#transformers/storefront_template_transformer";

/** `PUT …/storefront/template`: one of the templates this deployment serves. */
const templateValidator = vine.compile(vine.object({ template_key: vine.enum(availableTemplateKeys()) }));

interface ShopRow {
    slug: string;
    template_key: string;
}

/** The shop's slug and template, read on the request transaction (never the 60s resolution cache). */
async function loadShop(): Promise<ShopRow> {
    const row = (await currentTrx()
        .from("tenants")
        .where("id", String(currentTenantId()))
        .select("slug", "template_key")
        .first()) as ShopRow | undefined;
    if (!row) throw new ResourceNotFoundException("Shop not found");
    return row;
}

/** The templates an owner can pick from, plus the shop's current one even if this deployment dropped it. */
function pickerEntries(current: string): StorefrontTemplateEntry[] {
    const available = new Set<string>(availableTemplateKeys());
    return storefrontTemplates().filter((entry) => available.has(entry.key) || entry.key === current);
}

async function picker(ctx: HttpContext, shop: ShopRow) {
    const storefrontUrl = await storefrontUrlForTenant(currentTenantId(), shop.slug);
    return toAdminStorefrontTemplates({
        entries: pickerEntries(shop.template_key),
        current: shop.template_key,
        storefrontUrl,
        previewAllowed: templatePreviewAllowed(),
        i18n: ctx.i18n,
    });
}

/**
 * Online store → Shop template: the owner picks the storefront template their shop renders with.
 * Switching changes only the look; the catalog, orders and customers are untouched, and each
 * composable template keeps its own saved design (`storefront_designs` is per tenant × template),
 * so switching back restores it.
 */
export default class AdminStorefrontTemplatesController {
    /** `GET /api/v1/admin/storefront/templates`: the registry, localized, with the shop's current template. */
    async index(ctx: HttpContext) {
        return { data: await picker(ctx, await loadShop()) };
    }

    /**
     * `PUT /api/v1/admin/storefront/template`: activate a template. A no-op (no write, no audit, no
     * cache bust) when it is already the current one; otherwise it is audited and busts exactly what
     * the console's tenant PATCH busts: the tenant resolution cache (the storefront proxy picks the
     * route tree from it) and the whole shop's storefront cache (`t:{slug}` purge, after commit).
     */
    async update(ctx: HttpContext) {
        const { template_key: next } = await ctx.request.validateUsing(templateValidator);
        const shop = await loadShop();
        if (shop.template_key === next) return { data: await picker(ctx, shop) };

        const tenantId = currentTenantId();
        const trx = currentTrx();
        await trx
            .from("tenants")
            .where("id", String(tenantId))
            .update({ template_key: next, updated_at: DateTime.utc().toSQL()! });
        await recordAudit({
            ctx,
            action: "storefront.template.update",
            entityKind: "tenant",
            entityId: Number(tenantId),
            payload: { from: shop.template_key, to: next },
            trx,
        });
        await afterCommit(invalidateTenantResolution, trx);
        await CacheInvalidation.tenantChanged(tenantId);
        return { data: await picker(ctx, { ...shop, template_key: next }) };
    }
}
