import type { HttpContext } from "@adonisjs/core/http";
import type { Infer } from "@vinejs/vine/types";

import { BusinessRuleException, ResourceConflictException, ResourceNotFoundException } from "#exceptions/domain_exceptions";
import ShippingMethod from "#models/shipping_method";
import ShippingMethodTranslation from "#models/shipping_method_translation";
import ShippingZoneMethod from "#models/shipping_zone_method";
import { recordAudit } from "#services/admin_audit_log_service";
import { BudgetService } from "#services/ai/budget_service";
import { assertShopperTextsSafe, translationTexts } from "#services/ai/dlp";
import { CacheInvalidation } from "#services/cache_invalidation";
import { CARRIERS, type DeliveryMode, defaultMethodTitle, isKnownCarrier } from "#services/shipping/carriers";
import { currentTenantId } from "#services/tenant_context";
import { adminShippingMethodsView } from "#table_views/admin/shipping_methods";
import { collection, resource } from "#transformers/api_envelope";
import ShippingMethodTransformer, { modeOf } from "#transformers/shipping_method_transformer";
import {
    adminShippingMethodCreateValidator,
    adminShippingMethodListValidator,
    adminShippingMethodUpdateValidator,
} from "#validators/admin/shipping_validator";

type CreatePayload = Infer<typeof adminShippingMethodCreateValidator>;
type UpdatePayload = Infer<typeof adminShippingMethodUpdateValidator>;
type TranslationInput = NonNullable<CreatePayload["translations"]>[number];

/**
 * Admin CRUD over the tenant's shipping methods. A method is one way an order reaches the shopper —
 * its delivery mode (`scheduled` own fleet / courier with booked slots, `carrier` with an estimated
 * delivery range, `pickup`), who delivers, its handling time / dispatch cutoff / default transit and
 * its checkout title per locale. Where it is offered and at what price is configured per zone
 * (`shipping_zone_methods`). The `code` is the stable key the rate enumerator branches on
 * (`free_shipping` is priced by its zone `min_amount`), fixed at creation and derived from the
 * carrier / mode when not given. Writes invalidate the cached storefront rates (`shipping:zones`).
 */
export default class AdminShippingMethodsController {
    async index(ctx: HttpContext) {
        const parsed = await adminShippingMethodListValidator.validate(ctx.request.qs());
        const builder = ShippingMethod.query()
            .withCount("instances", (q) => q.as("zone_count"))
            .preload("translations");
        const { data: rows, meta } = await adminShippingMethodsView.run<ShippingMethod>(builder, parsed);
        const { data } = await collection<unknown>(
            ShippingMethodTransformer.transform(rows, ctx.i18n.locale).useVariant("forAdmin"),
        );
        return { data, meta };
    }

    async show(ctx: HttpContext) {
        const row = await this.findOrFail(ctx);
        return resource(ShippingMethodTransformer.transform(row, ctx.i18n.locale).useVariant("forAdmin"));
    }

    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminShippingMethodCreateValidator);
        await assertShopperTextsSafe([
            ...translationTexts(payload.translations as never, ["title", "description"], new Map()),
            { field: "title_default", value: payload.title_default },
            { field: "description_default", value: payload.description_default },
        ]);
        const mode: DeliveryMode = payload.delivery_mode ?? "carrier";
        const carrierCode = mode === "pickup" ? null : (payload.carrier_code ?? null);
        const carrierName = carrierCode === "other" ? (payload.carrier_name?.trim() ?? null) : null;
        this.assertCarrier(ctx, carrierCode, carrierName);

        let code = payload.code;
        if (code) {
            if (await ShippingMethod.findBy("code", code)) {
                throw new ResourceConflictException(
                    ctx.i18n.t("messages.errors.shipping.method_code_taken", {}, "Shipping method code already in use"),
                    { field: "code" },
                );
            }
        } else {
            code = await this.uniqueCode(derivedCode(mode, carrierCode));
        }

        const registryTransit = isKnownCarrier(carrierCode) ? CARRIERS[carrierCode].transit : null;
        const transitMin =
            payload.transit_min_days !== undefined
                ? payload.transit_min_days
                : mode === "carrier"
                  ? (registryTransit?.min ?? null)
                  : null;
        const transitMax =
            payload.transit_max_days !== undefined
                ? payload.transit_max_days
                : mode === "carrier"
                  ? (registryTransit?.max ?? null)
                  : null;
        this.assertTransit(ctx, transitMin, transitMax);

        const defaults = defaultMethodTitle({ code, mode, carrierCode, carrierName });
        const titles = resolveTitles(payload.translations ?? [], payload.title_default, defaults);

        const created = await ShippingMethod.create({
            code,
            titleDefault: titles.fa.title,
            descriptionDefault: payload.description_default ?? titles.fa.description ?? null,
            deliveryMode: mode,
            carrierCode,
            carrierName,
            handlingDays: payload.handling_days ?? (mode === "carrier" ? 1 : 0),
            dispatchCutoff: payload.dispatch_cutoff ?? null,
            transitMinDays: transitMin,
            transitMaxDays: transitMax,
        });
        for (const locale of ["fa", "en"] as const) {
            await ShippingMethodTranslation.create({
                shippingMethodId: Number(created.id),
                locale,
                title: titles[locale].title,
                description: titles[locale].description,
            });
        }
        await recordAudit({
            ctx,
            action: "shipping_methods.create",
            entityKind: "shipping_method",
            entityId: Number(created.id),
            payload: { code, delivery_mode: mode, carrier_code: carrierCode },
        });
        await CacheInvalidation.shippingZonesChanged(currentTenantId());
        ctx.response.status(201);
        const fresh = await this.load(Number(created.id));
        return resource(ShippingMethodTransformer.transform(fresh!, ctx.i18n.locale).useVariant("forAdmin"));
    }

    /** Partial update; a PATCH that changes nothing writes nothing and invalidates nothing. */
    async update(ctx: HttpContext) {
        const row = await this.findOrFail(ctx);
        const payload = await ctx.request.validateUsing(adminShippingMethodUpdateValidator);
        await assertShopperTextsSafe([
            ...translationTexts(
                payload.translations as never,
                ["title", "description"],
                new Map(row.translations.map((t) => [t.locale, { title: t.title, description: t.description }])),
            ),
            { field: "title_default", value: payload.title_default, previous: row.titleDefault },
            { field: "description_default", value: payload.description_default, previous: row.descriptionDefault },
        ]);
        this.applyDelivery(ctx, row, payload);

        let changed = false;
        if (payload.translations) {
            for (const input of payload.translations) {
                const description = emptyToNull(input.description);
                const existing = row.translations.find((t) => t.locale === input.locale);
                if (existing && existing.title === input.title && (existing.description ?? null) === description) continue;
                await ShippingMethodTranslation.updateOrCreate(
                    { shippingMethodId: Number(row.id), locale: input.locale },
                    { title: input.title, description },
                );
                changed = true;
                if (input.locale === "fa" && payload.title_default === undefined) row.titleDefault = input.title;
            }
        }
        if (payload.title_default !== undefined) row.titleDefault = payload.title_default;
        if (payload.description_default !== undefined) row.descriptionDefault = payload.description_default;
        if (row.$isDirty) {
            await row.save();
            changed = true;
        }
        if (changed) {
            await recordAudit({
                ctx,
                action: "shipping_methods.update",
                entityKind: "shipping_method",
                entityId: Number(row.id),
                payload: { fields: Object.keys(payload) },
            });
            await CacheInvalidation.shippingZonesChanged(currentTenantId());
        }
        const fresh = await this.load(Number(row.id));
        return resource(ShippingMethodTransformer.transform(fresh!, ctx.i18n.locale).useVariant("forAdmin"));
    }

    /** Refused with 409 while any zone still offers the method (`ON DELETE RESTRICT`). */
    async destroy(ctx: HttpContext) {
        const row = await this.findOrFail(ctx);
        await BudgetService.consumeTrash(ctx.mcp);
        const inUse = await ShippingZoneMethod.query().where("method_id", Number(row.id)).first();
        if (inUse) {
            throw new ResourceConflictException(
                ctx.i18n.t("messages.errors.shipping.method_in_use", {}, "Remove this method from every zone first"),
                { rule: "shipping_method.in_use" },
            );
        }
        await row.delete();
        await recordAudit({ ctx, action: "shipping_methods.delete", entityKind: "shipping_method", entityId: Number(row.id) });
        await CacheInvalidation.shippingZonesChanged(currentTenantId());
        return ctx.response.status(204);
    }

    /** Folds the delivery fields of a PATCH onto the row (unchanged values leave it clean). */
    private applyDelivery(ctx: HttpContext, row: ShippingMethod, payload: UpdatePayload): void {
        const mode = payload.delivery_mode ?? modeOf(row);
        let carrierCode = payload.carrier_code !== undefined ? payload.carrier_code : (row.carrierCode ?? null);
        if (mode === "pickup") carrierCode = null;
        let carrierName = payload.carrier_name !== undefined ? emptyToNull(payload.carrier_name) : (row.carrierName ?? null);
        if (carrierCode !== "other") carrierName = null;
        this.assertCarrier(ctx, carrierCode, carrierName);
        const transitMin = payload.transit_min_days !== undefined ? payload.transit_min_days : (row.transitMinDays ?? null);
        const transitMax = payload.transit_max_days !== undefined ? payload.transit_max_days : (row.transitMaxDays ?? null);
        this.assertTransit(ctx, transitMin, transitMax);

        if (mode !== row.deliveryMode) row.deliveryMode = mode;
        if (carrierCode !== (row.carrierCode ?? null)) row.carrierCode = carrierCode;
        if (carrierName !== (row.carrierName ?? null)) row.carrierName = carrierName;
        if (transitMin !== (row.transitMinDays ?? null)) row.transitMinDays = transitMin;
        if (transitMax !== (row.transitMaxDays ?? null)) row.transitMaxDays = transitMax;
        if (payload.handling_days !== undefined && payload.handling_days !== Number(row.handlingDays)) {
            row.handlingDays = payload.handling_days;
        }
        if (payload.dispatch_cutoff !== undefined && (payload.dispatch_cutoff ?? null) !== (row.dispatchCutoff ?? null)) {
            row.dispatchCutoff = payload.dispatch_cutoff ?? null;
        }
    }

    private assertCarrier(ctx: HttpContext, carrierCode: string | null, carrierName: string | null): void {
        if (carrierCode === "other" && !carrierName) {
            throw new BusinessRuleException(
                ctx.i18n.t("messages.errors.shipping.carrier_name_required", {}, "Name the carrier"),
                "shipping_method.carrier_name.required",
                { field: "carrier_name" },
            );
        }
    }

    private assertTransit(ctx: HttpContext, min: number | null, max: number | null): void {
        if (min !== null && max !== null && min > max) {
            throw new BusinessRuleException(
                ctx.i18n.t("messages.errors.shipping.transit_range", {}, "The fastest transit time cannot exceed the slowest"),
                "shipping_method.transit.range",
                { field: "transit_min_days" },
            );
        }
    }

    /** `base`, or `base_2`, `base_3`, … — the first code the tenant does not use yet. */
    private async uniqueCode(base: string): Promise<string> {
        const taken = new Set(
            (await ShippingMethod.query().where("code", "like", `${base}%`).select("code")).map((row) => row.code),
        );
        if (!taken.has(base)) return base;
        for (let n = 2; ; n += 1) {
            const candidate = `${base}_${n}`;
            if (!taken.has(candidate)) return candidate;
        }
    }

    private async load(id: number): Promise<ShippingMethod | null> {
        return ShippingMethod.query()
            .where("id", id)
            .withCount("instances", (q) => q.as("zone_count"))
            .preload("translations")
            .first();
    }

    private async findOrFail(ctx: HttpContext): Promise<ShippingMethod> {
        const id = Number(ctx.params.id);
        const row = Number.isSafeInteger(id) && id > 0 ? await this.load(id) : null;
        if (!row) {
            throw new ResourceNotFoundException(
                ctx.i18n.t("messages.errors.shipping.method_not_found", {}, "Shipping method not found"),
            );
        }
        return row;
    }
}

/** The machine code a new method gets when none is given: its carrier, else its mode. */
function derivedCode(mode: DeliveryMode, carrierCode: string | null): string {
    if (carrierCode && carrierCode !== "other") return carrierCode;
    if (mode === "pickup") return "pickup";
    if (mode === "scheduled") return "courier";
    return carrierCode === "other" ? "carrier" : "standard";
}

/**
 * fa + en titles for a new method: the sent translations, `title_default` as the fa title when no fa
 * translation was sent, and the registry default for anything still missing.
 */
function resolveTitles(
    inputs: TranslationInput[],
    titleDefault: string | undefined,
    defaults: { fa: string; en: string },
): Record<"fa" | "en", { title: string; description: string | null }> {
    const byLocale = new Map(inputs.map((input) => [input.locale, input]));
    const pickLocale = (locale: "fa" | "en") => {
        const input = byLocale.get(locale);
        const fallback = locale === "fa" ? (titleDefault ?? defaults.fa) : defaults.en;
        return { title: input?.title ?? fallback, description: emptyToNull(input?.description) };
    };
    return { fa: pickLocale("fa"), en: pickLocale("en") };
}

function emptyToNull(value: string | null | undefined): string | null {
    if (value === undefined || value === null) return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}
