import type { HttpContext } from "@adonisjs/core/http";

import { BusinessRuleException, ResourceNotFoundException } from "#exceptions/domain_exceptions";
import Region from "#models/region";
import TaxClass from "#models/tax_class";
import TaxRate from "#models/tax_rate";
import { recordAudit } from "#services/admin_audit_log_service";
import { BudgetService } from "#services/ai/budget_service";
import { reorderSiblings, withReorderErrors } from "#services/reorder_service";
import { adminTaxRatesView } from "#table_views/admin/tax_rates";
import { collection, resource } from "#transformers/api_envelope";
import TaxRateTransformer from "#transformers/tax_rate_transformer";
import { adminTaxRateReorderValidator } from "#validators/admin/reorder_validator";
import {
    adminTaxRateCreateValidator,
    adminTaxRateListValidator,
    adminTaxRateUpdateValidator,
} from "#validators/admin/tax_rate_validator";

type CreatePayload = Awaited<ReturnType<typeof adminTaxRateCreateValidator.validate>>;
type UpdatePayload = Awaited<ReturnType<typeof adminTaxRateUpdateValidator.validate>>;

/**
 * Admin CRUD over `tax_rates` — the rows `fetchRates` (`#services/tax_calculator`) stacks at checkout.
 * Region is addressed by its stable `regions.code` on the wire and stored as `region_id`; a region
 * implies its country, so a rate with a region but no country inherits the region's country and a
 * mismatching pair is rejected. Tax rates are read live (uncached) by the calculator, so writes need
 * no cache invalidation.
 */
export default class AdminTaxRatesController {
    async index(ctx: HttpContext) {
        const parsed = await adminTaxRateListValidator.validate(ctx.request.qs());
        const { data: rows, meta } = await adminTaxRatesView.run<TaxRate>(TaxRate.query().preload("region"), parsed);
        const { data } = await collection<unknown>(TaxRateTransformer.transform(rows).useVariant("forAdmin"));
        return { data, meta };
    }

    async show(ctx: HttpContext) {
        const row = await this.findOrFail(ctx);
        return resource(TaxRateTransformer.transform(row).useVariant("forAdmin"));
    }

    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminTaxRateCreateValidator);
        const row = new TaxRate();
        await this.apply(ctx, row, payload);
        if (payload.ordering === undefined) row.ordering = await this.nextOrdering(Number(row.taxClassId));
        await row.save();
        /** Re-read so DB-defaulted columns (`priority`, `compound`, …) reach the response. */
        await row.refresh();
        await row.load("region");
        await recordAudit({
            ctx,
            action: "tax_rates.create",
            entityKind: "tax_rate",
            entityId: Number(row.id),
            payload: { fields: Object.keys(payload) },
        });
        ctx.response.status(201);
        return resource(TaxRateTransformer.transform(row).useVariant("forAdmin"));
    }

    /** Partial update. A PATCH that changes nothing issues no write (Lucid saves dirty columns only). */
    async update(ctx: HttpContext) {
        const row = await this.findOrFail(ctx);
        const payload = await ctx.request.validateUsing(adminTaxRateUpdateValidator);
        await this.apply(ctx, row, payload);
        if (row.$isDirty) {
            const fields = Object.keys(row.$dirty);
            await row.save();
            await recordAudit({
                ctx,
                action: "tax_rates.update",
                entityKind: "tax_rate",
                entityId: Number(row.id),
                payload: { fields },
            });
        }
        await row.load("region");
        return resource(TaxRateTransformer.transform(row).useVariant("forAdmin"));
    }

    /**
     * `POST /tax-rates/reorder` — the evaluation order of one class's rates, set by dragging rows.
     * `ordering` only breaks ties inside a priority, so the admin keeps drags within one priority
     * group; the server stores the submitted order as contiguous positions either way. An unchanged
     * order writes nothing and records no audit row.
     */
    async reorder(ctx: HttpContext) {
        const { tax_class_id: taxClassId, ids } = await ctx.request.validateUsing(adminTaxRateReorderValidator);
        const { changed, rows } = await withReorderErrors(ctx, () =>
            reorderSiblings({
                model: TaxRate,
                attribute: "ordering",
                ids,
                scope: (query) => query.where("tax_class_id", taxClassId).preload("region"),
            }),
        );
        if (changed) {
            await recordAudit({
                ctx,
                action: "tax_rates.reorder",
                entityKind: "tax_class",
                entityId: taxClassId,
                payload: { ids },
            });
        }
        const { data } = await collection<unknown>(TaxRateTransformer.transform(rows).useVariant("forAdmin"));
        return { data };
    }

    async destroy(ctx: HttpContext) {
        const row = await this.findOrFail(ctx);
        await BudgetService.consumeTrash(ctx.mcp);
        await row.delete();
        await recordAudit({ ctx, action: "tax_rates.delete", entityKind: "tax_rate", entityId: Number(row.id) });
        return ctx.response.status(204);
    }

    /** A new rate goes to the end of its class, so it never jumps ahead of a hand-ordered rate. */
    private async nextOrdering(taxClassId: number): Promise<number> {
        const last = await TaxRate.query().where("tax_class_id", taxClassId).max("ordering as max_ordering").first();
        return Number((last?.$extras as { max_ordering?: number | null } | undefined)?.max_ordering ?? -1) + 1;
    }

    private async findOrFail(ctx: HttpContext): Promise<TaxRate> {
        const id = Number(ctx.params.id);
        const row = Number.isSafeInteger(id) && id > 0 ? await TaxRate.query().where("id", id).preload("region").first() : null;
        if (!row) {
            throw new ResourceNotFoundException(ctx.i18n.t("messages.errors.tax.rate_not_found", {}, "Tax rate not found"));
        }
        return row;
    }

    /** Copies the validated payload onto the model, resolving the class + region references. */
    private async apply(ctx: HttpContext, row: TaxRate, payload: CreatePayload | UpdatePayload): Promise<void> {
        if (payload.tax_class_id !== undefined && Number(row.taxClassId) !== payload.tax_class_id) {
            const taxClass = await TaxClass.find(payload.tax_class_id);
            if (!taxClass) {
                throw new BusinessRuleException(
                    ctx.i18n.t("messages.errors.tax.class_not_found", {}, "Tax class not found"),
                    "tax_rate.tax_class.unknown",
                    { field: "tax_class_id" },
                );
            }
            row.taxClassId = Number(taxClass.id);
        }

        let country = payload.country === undefined ? (row.country?.trim() ?? null) : payload.country;
        let regionId = row.regionId === null || row.regionId === undefined ? null : Number(row.regionId);
        if (payload.region_code !== undefined) {
            if (payload.region_code === null || payload.region_code === "") {
                regionId = null;
            } else {
                const region = await Region.findBy("code", payload.region_code);
                if (!region) {
                    throw new BusinessRuleException(
                        ctx.i18n.t("messages.errors.tax.region_unknown", {}, "Unknown region"),
                        "tax_rate.region.unknown",
                        { field: "region_code" },
                    );
                }
                regionId = Number(region.id);
                country ??= region.countryCode;
            }
        }
        if (regionId !== null) {
            const region = await Region.find(regionId);
            if (region && country !== region.countryCode) {
                throw new BusinessRuleException(
                    ctx.i18n.t("messages.errors.tax.region_country_mismatch", {}, "Region does not belong to the country"),
                    "tax_rate.region.country_mismatch",
                    { field: "region_code" },
                );
            }
        }
        if ((row.country?.trim() ?? null) !== country) row.country = country;
        if ((row.regionId === null || row.regionId === undefined ? null : Number(row.regionId)) !== regionId) {
            row.regionId = regionId;
        }

        if (payload.postcodes !== undefined) row.postcodes = normaliseList(payload.postcodes);
        if (payload.cities !== undefined) row.cities = normaliseList(payload.cities);
        if (payload.rate !== undefined && Number.parseFloat(row.rate ?? "NaN") !== payload.rate) {
            row.rate = payload.rate.toFixed(4);
        }
        if (payload.label !== undefined) row.label = payload.label;
        if (payload.priority !== undefined) row.priority = payload.priority;
        if (payload.compound !== undefined) row.compound = payload.compound;
        if (payload.applies_to_shipping !== undefined) row.appliesToShipping = payload.applies_to_shipping;
        if (payload.ordering !== undefined) row.ordering = payload.ordering;
    }
}

/** Empty / missing lists mean "match any" and are stored as NULL; duplicates are dropped. */
function normaliseList(values: string[] | null): string[] | null {
    if (values === null) return null;
    const unique = [...new Set(values.map((value) => value.trim()).filter((value) => value.length > 0))];
    return unique.length > 0 ? unique : null;
}
