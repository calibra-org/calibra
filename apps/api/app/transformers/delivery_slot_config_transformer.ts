import { BaseTransformer } from "@adonisjs/core/transformers";

import type DeliverySlotConfig from "#models/delivery_slot_config";
import type DeliverySlotWindow from "#models/delivery_slot_window";
import { DELIVERY_SLOT_TIMEZONE } from "#services/delivery_slots/calendar";
import { rulesOf } from "#services/delivery_slots/delivery_slot_service";

export interface DeliverySlotConfigView {
    methodId: number;
    /** `null` when the method was never configured — the defaults below are returned instead. */
    config: DeliverySlotConfig | null;
    windows: DeliverySlotWindow[];
}

/** Defaults an unconfigured method shows in the editor: every day except Friday. */
export const DEFAULT_SLOT_RULES = {
    enabled: false,
    delivery_days: [1, 2, 3, 4, 6, 7],
    lead_time_minutes: 120,
    same_day_cutoff: null as string | null,
    days_ahead: 7,
    day_surcharges: {} as Record<string, number>,
    closed_dates: [] as string[],
};

/**
 * Admin shape of a shipping method's delivery calendar (`GET|PUT /admin/shipping-methods/:id/delivery-slots`).
 * Weekdays are Luxon numbers (1 = Monday … 7 = Sunday), times are Tehran wall clock `HH:MM`,
 * surcharges are Rial minor units; windows come in their display (`position`) order.
 */
export default class DeliverySlotConfigTransformer extends BaseTransformer<DeliverySlotConfigView> {
    toObject() {
        const { methodId, config, windows } = this.resource;
        const rules = config ? rulesOf(config) : null;
        return {
            shipping_method_id: methodId,
            timezone: DELIVERY_SLOT_TIMEZONE,
            configured: config !== null,
            enabled: config ? Boolean(config.enabled) : DEFAULT_SLOT_RULES.enabled,
            delivery_days: rules ? [...rules.deliveryDays].sort((a, b) => a - b) : DEFAULT_SLOT_RULES.delivery_days,
            lead_time_minutes: rules ? rules.leadTimeMinutes : DEFAULT_SLOT_RULES.lead_time_minutes,
            same_day_cutoff: rules ? rules.sameDayCutoff : DEFAULT_SLOT_RULES.same_day_cutoff,
            days_ahead: rules ? rules.daysAhead : DEFAULT_SLOT_RULES.days_ahead,
            day_surcharges: rules ? rules.daySurcharges : DEFAULT_SLOT_RULES.day_surcharges,
            closed_dates: rules ? [...rules.closedDates].sort() : DEFAULT_SLOT_RULES.closed_dates,
            windows: windows.map((row) => ({
                id: Number(row.id),
                starts_at: row.startsAt,
                ends_at: row.endsAt,
                capacity: row.capacity === null ? null : Number(row.capacity),
                surcharge: Number(row.surcharge ?? 0),
                position: Number(row.position),
            })),
            updated_at: config?.updatedAt?.toISO() ?? null,
        };
    }
}
