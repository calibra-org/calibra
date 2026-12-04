import type { HttpContext } from "@adonisjs/core/http";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import { recordAudit } from "#services/admin_audit_log_service";
import { explainProduct } from "#services/recs/explain";
import {
    listCategoryCardSettings,
    readCategoryCardSettings,
    readMerchantSettings,
    readProductRecSettings,
    setCategoryCardSettings,
    setProductAutomatic,
    updateMerchantSettings,
} from "#services/recs/merchant_controls";
import { currentTrx } from "#services/tenant_context";
import { recsCategoryValidator, recsProductValidator, recsSettingsValidator } from "#validators/admin/recommendations_validator";

const idParam = (ctx: HttpContext) => Number(ctx.request.param("id"));

/**
 * The merchant's recommendation controls (`docs/recommendations.md` §6.7, §6.10; service
 * `#services/recs/merchant_controls`). Not cached: owners expect live state, and every read is a
 * handful of indexed statements. Writes no-op (no audit, no bust) when nothing changed.
 */
export default class RecommendationsController {
    async showSettings() {
        return { data: await readMerchantSettings() };
    }

    async updateSettings(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(recsSettingsValidator);
        const { settings, changed } = await updateMerchantSettings(payload);
        if (changed) {
            await recordAudit({
                ctx,
                action: "recommendations.exclusions.update",
                entityKind: "rec_settings",
                entityId: null,
                payload: {
                    products: settings.excluded_product_ids.length,
                    categories: settings.excluded_category_ids.length,
                    brands: settings.excluded_brand_ids.length,
                },
                trx: currentTrx(),
            });
        }
        return { data: settings, changed };
    }

    async showProduct(ctx: HttpContext) {
        const settings = await readProductRecSettings(idParam(ctx));
        if (!settings) throw new ResourceNotFoundException("Product not found");
        return { data: settings };
    }

    async updateProduct(ctx: HttpContext) {
        const { automatic } = await ctx.request.validateUsing(recsProductValidator);
        const result = await setProductAutomatic(idParam(ctx), automatic);
        if (!result) throw new ResourceNotFoundException("Product not found");
        if (result.changed) {
            await recordAudit({
                ctx,
                action: "recommendations.product.automatic",
                entityKind: "product",
                entityId: idParam(ctx),
                payload: { automatic },
                trx: currentTrx(),
            });
        }
        return { data: result.settings, changed: result.changed };
    }

    async listCategories() {
        return { data: await listCategoryCardSettings() };
    }

    async showCategory(ctx: HttpContext) {
        const settings = await readCategoryCardSettings(idParam(ctx));
        if (!settings) throw new ResourceNotFoundException("Category not found");
        return { data: settings };
    }

    async updateCategory(ctx: HttpContext) {
        const { headline, price_band: band } = await ctx.request.validateUsing(recsCategoryValidator);
        /** An absent language keeps what is stored; only the languages sent are written. */
        const patch: Partial<Record<"fa" | "en", string | null>> = {};
        for (const locale of ["fa", "en"] as const) {
            if (headline?.[locale] !== undefined) patch[locale] = headline[locale];
        }
        const before = await readCategoryCardSettings(idParam(ctx));
        const result = await setCategoryCardSettings(idParam(ctx), {
            ...(headline ? { headline: patch } : {}),
            ...(band?.threshold !== undefined ? { priceBandThreshold: band.threshold } : {}),
            ...(band?.enabled !== undefined ? { priceBandEnabled: band.enabled } : {}),
        });
        if (!result || !before) throw new ResourceNotFoundException("Category not found");
        if (result.changed) {
            const headlineChanged =
                before.headline.fa !== result.settings.headline.fa || before.headline.en !== result.settings.headline.en;
            if (headlineChanged) {
                await recordAudit({
                    ctx,
                    action: "recommendations.category.headline",
                    entityKind: "product_category",
                    entityId: idParam(ctx),
                    payload: { locales: Object.keys(patch) },
                    trx: currentTrx(),
                });
            }
            const bandChanged =
                before.price_band.threshold !== result.settings.price_band.threshold ||
                before.price_band.enabled !== result.settings.price_band.enabled;
            if (bandChanged) {
                await recordAudit({
                    ctx,
                    action: "recommendations.category.price_band",
                    entityKind: "product_category",
                    entityId: idParam(ctx),
                    payload: { threshold: result.settings.price_band.threshold, enabled: result.settings.price_band.enabled },
                    trx: currentTrx(),
                });
            }
        }
        return { data: result.settings, changed: result.changed };
    }

    async explain(ctx: HttpContext) {
        const result = await explainProduct(idParam(ctx), ctx.i18n.locale);
        if (!result) throw new ResourceNotFoundException("Product not found");
        return { data: result };
    }
}
