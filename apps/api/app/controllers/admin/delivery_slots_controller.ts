import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import { BusinessRuleException, ResourceNotFoundException } from "#exceptions/domain_exceptions";
import DeliverySlotConfig from "#models/delivery_slot_config";
import DeliverySlotWindow from "#models/delivery_slot_window";
import ShippingMethod from "#models/shipping_method";
import { recordAudit } from "#services/admin_audit_log_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import { parseClock } from "#services/delivery_slots/calendar";
import { currentTenantId, withTenantTransaction } from "#services/tenant_context";
import DeliverySlotConfigTransformer from "#transformers/delivery_slot_config_transformer";
import { type AdminDeliverySlotsPayload, adminDeliverySlotsUpdateValidator } from "#validators/admin/delivery_slots_validator";

/** `24:00` counts as the end of the day; everything else goes through {@link parseClock}. */
function endMinutes(value: string): number {
    return value === "24:00" ? 24 * 60 : (parseClock(value) ?? 0);
}

type PresentedCalendar = ReturnType<DeliverySlotConfigTransformer["toObject"]>;

/**
 * Would saving `payload` leave the stored calendar exactly as it is? Compared on the normalized
 * document (sorted weekdays / dates, positive weekday surcharges, windows in order with their ids),
 * so a save that only re-sends what is there writes nothing and leaves no audit row.
 */
function sameDocument(current: PresentedCalendar, payload: AdminDeliverySlotsPayload): boolean {
    const normalize = (doc: {
        enabled: boolean;
        delivery_days: number[];
        lead_time_minutes: number;
        same_day_cutoff: string | null | undefined;
        days_ahead: number;
        day_surcharges: Record<string, number>;
        closed_dates: string[];
        windows: Array<{
            id?: number | null;
            starts_at: string;
            ends_at: string;
            capacity?: number | null;
            surcharge?: number | null;
        }>;
    }) =>
        JSON.stringify({
            enabled: doc.enabled,
            delivery_days: [...doc.delivery_days].sort((a, b) => a - b),
            lead_time_minutes: doc.lead_time_minutes,
            same_day_cutoff: doc.same_day_cutoff ?? null,
            days_ahead: doc.days_ahead,
            day_surcharges: Object.entries(doc.day_surcharges)
                .filter(([, amount]) => Number(amount) > 0)
                .map(([day, amount]) => [day, Number(amount)])
                .sort(),
            closed_dates: [...doc.closed_dates].sort(),
            windows: doc.windows.map((w) => [w.id ?? null, w.starts_at, w.ends_at, w.capacity ?? null, Number(w.surcharge ?? 0)]),
        });
    return normalize(current) === normalize(payload);
}

/**
 * Admin editor for a shipping method's delivery time slots: the calendar rules (delivery weekdays,
 * lead time, same-day cutoff, booking horizon, weekday surcharges, closed dates) and the ordered
 * time windows with optional capacity and surcharge. One document per method, saved with an
 * explicit "Save" — a save that changes nothing writes nothing.
 */
export default class AdminDeliverySlotsController {
    async show(ctx: HttpContext) {
        const method = await this.findMethod(ctx);
        return { data: await this.present(Number(method.id)) };
    }

    async update(ctx: HttpContext) {
        const method = await this.findMethod(ctx);
        const methodId = Number(method.id);
        const payload = await ctx.request.validateUsing(adminDeliverySlotsUpdateValidator);
        this.assertConsistent(ctx, payload);

        const before = await this.present(methodId);
        if (before.configured && sameDocument(before, payload)) {
            return { data: before };
        }
        await withTenantTransaction(async (trx) => {
            const config =
                (await DeliverySlotConfig.query({ client: trx }).where("shipping_method_id", methodId).forUpdate().first()) ??
                new DeliverySlotConfig();
            config.useTransaction(trx);
            config.shippingMethodId = methodId;
            config.enabled = payload.enabled;
            config.deliveryDays = [...payload.delivery_days].sort((a, b) => a - b);
            config.leadTimeMinutes = payload.lead_time_minutes;
            config.sameDayCutoff = payload.same_day_cutoff ?? null;
            config.daysAhead = payload.days_ahead;
            config.daySurcharges = Object.fromEntries(
                Object.entries(payload.day_surcharges).filter(([day, amount]) => /^[1-7]$/.test(day) && amount > 0),
            );
            config.closedDates = [...payload.closed_dates].sort();

            const existing = await DeliverySlotWindow.query({ client: trx }).where("shipping_method_id", methodId);
            const byId = new Map(existing.map((row) => [Number(row.id), row]));
            const keep = new Set<number>();
            const writes: DeliverySlotWindow[] = [];
            payload.windows.forEach((input, index) => {
                const row = (input.id ? byId.get(Number(input.id)) : undefined) ?? new DeliverySlotWindow();
                row.useTransaction(trx);
                row.shippingMethodId = methodId;
                row.startsAt = input.starts_at;
                row.endsAt = input.ends_at;
                row.capacity = input.capacity ?? null;
                row.surcharge = input.surcharge ?? 0;
                row.position = index;
                if (row.$isPersisted) keep.add(Number(row.id));
                writes.push(row);
            });
            const removed = existing.filter((row) => !keep.has(Number(row.id)));
            await config.save();
            for (const row of removed) await row.delete();
            for (const row of writes) if (row.$isDirty || !row.$isPersisted) await row.save();
            /** Switching time slots on makes the method a booked (`scheduled`) delivery — only those offer slots. */
            if (payload.enabled && method.deliveryMode !== "scheduled") {
                method.useTransaction(trx);
                method.deliveryMode = "scheduled";
                await method.save();
            }
        });
        await CacheInvalidation.shippingZonesChanged(currentTenantId());

        await recordAudit({
            ctx,
            action: "shipping_methods.delivery_slots.update",
            entityKind: "shipping_method",
            entityId: methodId,
            payload: { before, after: payload },
        });
        return { data: await this.present(methodId) };
    }

    /** Start before end, no two windows overlapping, at least one window and weekday when enabled. */
    private assertConsistent(ctx: HttpContext, payload: AdminDeliverySlotsPayload): void {
        const fail = (rule: string, fallback: string) => {
            throw new BusinessRuleException(
                ctx.i18n.t(`messages.errors.delivery_slots.${rule}`, {}, fallback),
                `delivery_slots.${rule}`,
            );
        };
        const spans = payload.windows.map((w) => ({ start: parseClock(w.starts_at) ?? 0, end: endMinutes(w.ends_at) }));
        if (spans.some((span) => span.end <= span.start)) fail("window_order", "A window must end after it starts");
        const sorted = [...spans].sort((a, b) => a.start - b.start);
        for (let i = 1; i < sorted.length; i += 1) {
            if (sorted[i]!.start < sorted[i - 1]!.end) fail("window_overlap", "Delivery windows must not overlap");
        }
        if (payload.enabled && payload.windows.length === 0) fail("windows_required", "Add at least one delivery window");
        if (payload.enabled && payload.delivery_days.length === 0) fail("days_required", "Pick at least one delivery day");
        for (const date of payload.closed_dates) {
            if (!DateTime.fromISO(date).isValid) fail("closed_date_invalid", "A closed date is not a valid date");
        }
    }

    private async present(methodId: number) {
        const config = await DeliverySlotConfig.query().where("shipping_method_id", methodId).first();
        const windows = await DeliverySlotWindow.query()
            .where("shipping_method_id", methodId)
            .orderBy("position", "asc")
            .orderBy("id", "asc");
        return new DeliverySlotConfigTransformer({ methodId, config: config ?? null, windows }).toObject();
    }

    private async findMethod(ctx: HttpContext): Promise<ShippingMethod> {
        const id = Number(ctx.params.id);
        const method = Number.isSafeInteger(id) && id > 0 ? await ShippingMethod.find(id) : null;
        if (!method) {
            throw new ResourceNotFoundException(
                ctx.i18n.t("messages.errors.shipping.method_not_found", {}, "Shipping method not found"),
            );
        }
        return method;
    }
}
