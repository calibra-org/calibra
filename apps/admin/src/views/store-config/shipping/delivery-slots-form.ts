import type { AdminDeliverySlotConfig, AdminDeliverySlotConfigInput } from "#/lib/queries/shipping";

/**
 * Weekdays in the order an Iranian shop reads a week — Saturday first. Values are Luxon numbers
 * (1 = Monday … 7 = Sunday), the numbering the API stores.
 */
export const WEEKDAYS_SATURDAY_FIRST = [6, 7, 1, 2, 3, 4, 5] as const;

/** One editable window. `key` is a client-only identity so unsaved rows can be dragged too. */
export interface WindowDraft {
    key: string;
    id: number | null;
    startsAt: string;
    endsAt: string;
    capacity: number | null;
    surcharge: number;
}

/** The editor's whole state — one document, saved with one PUT. */
export interface SlotsDraft {
    enabled: boolean;
    deliveryDays: number[];
    leadTimeMinutes: number;
    sameDayCutoff: string | null;
    daysAhead: number;
    daySurcharges: Record<string, number>;
    closedDates: string[];
    windows: WindowDraft[];
}

let keySeq = 0;
function nextKey(): string {
    keySeq += 1;
    return `new-${keySeq}`;
}

/** Seed the editor from the API payload. */
export function draftFromConfig(config: AdminDeliverySlotConfig): SlotsDraft {
    return {
        enabled: config.enabled,
        deliveryDays: [...config.delivery_days],
        leadTimeMinutes: config.lead_time_minutes,
        sameDayCutoff: config.same_day_cutoff ?? null,
        daysAhead: config.days_ahead,
        daySurcharges: { ...config.day_surcharges },
        closedDates: [...config.closed_dates],
        windows: config.windows.map((w) => ({
            key: `w-${w.id}`,
            id: w.id,
            startsAt: w.starts_at,
            endsAt: w.ends_at,
            capacity: w.capacity ?? null,
            surcharge: w.surcharge,
        })),
    };
}

/**
 * A new window, starting where the last one ends (and four hours long), so adding the usual
 * "09–13, 13–17, 17–21" set is three clicks.
 */
export function newWindow(windows: WindowDraft[]): WindowDraft {
    const last = windows.at(-1);
    const start = last ? Math.min(toMinutes(last.endsAt) ?? 9 * 60, 23 * 60) : 9 * 60;
    const end = Math.min(start + 4 * 60, 24 * 60);
    return { key: nextKey(), id: null, startsAt: fromMinutes(start), endsAt: fromMinutes(end), capacity: null, surcharge: 0 };
}

/** Reorder the windows to the ids `SortableList` reports (drag and drop). */
export function reorderWindows(windows: WindowDraft[], keys: Array<string | number>): WindowDraft[] {
    const byKey = new Map(windows.map((w) => [w.key, w]));
    return keys.flatMap((key) => {
        const row = byKey.get(String(key));
        return row ? [row] : [];
    });
}

/** `HH:MM` (or `24:00`) → minutes after midnight, `null` for anything else. */
export function toMinutes(value: string): number | null {
    if (value === "24:00") return 24 * 60;
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function fromMinutes(total: number): string {
    if (total >= 24 * 60) return "24:00";
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Client-side problems, as `Shipping.deliverySlots.errors.*` keys, keyed by window `key` or `"form"`. */
export type SlotsErrors = Record<string, string>;

/**
 * The same rules the API enforces, checked before the request so the operator sees them on the
 * row: valid times, end after start, no overlaps, and — when enabled — at least one window and one
 * delivery day. The API re-checks and its message wins if anything slips through.
 */
export function validateDraft(draft: SlotsDraft): SlotsErrors {
    const errors: SlotsErrors = {};
    const spans: Array<{ key: string; start: number; end: number }> = [];
    for (const w of draft.windows) {
        const start = toMinutes(w.startsAt);
        const end = toMinutes(w.endsAt);
        if (start === null || end === null || start === 24 * 60) {
            errors[w.key] = "timeInvalid";
            continue;
        }
        if (end <= start) {
            errors[w.key] = "endBeforeStart";
            continue;
        }
        spans.push({ key: w.key, start, end });
    }
    const sorted = [...spans].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i += 1) {
        if (sorted[i]!.start < sorted[i - 1]!.end) errors[sorted[i]!.key] = "overlap";
    }
    if (draft.enabled && draft.windows.length === 0) errors.form = "windowsRequired";
    else if (draft.enabled && draft.deliveryDays.length === 0) errors.form = "daysRequired";
    if (draft.sameDayCutoff !== null && toMinutes(draft.sameDayCutoff) === null) errors.cutoff = "timeInvalid";
    return errors;
}

/**
 * The PUT body. `windows` goes in the dragged order — that array order IS the display order the
 * API stores (positions are assigned from it), so reordering persists with the explicit Save rather
 * than through a separate reorder endpoint: windows can be unsaved rows that have no id yet.
 */
export function draftToPayload(draft: SlotsDraft): AdminDeliverySlotConfigInput {
    return {
        enabled: draft.enabled,
        delivery_days: [...draft.deliveryDays].sort((a, b) => a - b),
        lead_time_minutes: Math.max(0, Math.round(draft.leadTimeMinutes)),
        same_day_cutoff: draft.sameDayCutoff,
        days_ahead: Math.min(30, Math.max(1, Math.round(draft.daysAhead))),
        day_surcharges: Object.fromEntries(Object.entries(draft.daySurcharges).filter(([, amount]) => amount > 0)),
        closed_dates: [...draft.closedDates].sort(),
        windows: draft.windows.map((w) => ({
            ...(w.id !== null ? { id: w.id } : {}),
            starts_at: w.startsAt,
            ends_at: w.endsAt,
            capacity: w.capacity,
            surcharge: w.surcharge,
        })),
    };
}
