import { calendarDayDiff } from "#/lib/format";

/**
 * Pure tone rules behind the cell vocabulary (CELLS.md "Cell vocabulary"). Kept free of React so
 * the rationing and thresholds are unit-tested on their own and shared by every grid.
 */

/**
 * A coloured accent a row can show, ranked from the highest: an attention signal (danger or
 * warning text, a warning or danger meter, an attention pill), the status pill, the rating stars,
 * the type indicator's tint.
 */
export type RowAccent = "attention" | "status" | "rating" | "type";

export const ROW_ACCENT_RANK: readonly RowAccent[] = ["attention", "status", "rating", "type"];

/** Restraint rule 1: a row shows at most two coloured accents. */
export const MAX_ROW_ACCENTS = 2;

/**
 * Which of a row's accents keep their colour. Pass the accents the row would show; the result is
 * `true` for the ones that keep their hue and `false` for the ones that render neutral in this row
 * only (the lowest-ranked go first). Accents not passed come back `false`.
 */
export function rationRowAccents(
    present: Partial<Record<RowAccent, boolean>>,
    max: number = MAX_ROW_ACCENTS,
): Record<RowAccent, boolean> {
    const kept: Record<RowAccent, boolean> = { attention: false, status: false, rating: false, type: false };
    let used = 0;
    for (const accent of ROW_ACCENT_RANK) {
        if (present[accent] !== true || used >= max) continue;
        kept[accent] = true;
        used += 1;
    }
    return kept;
}

export type MeterTone = "neutral" | "warning" | "danger";

/** A capped meter's fill: neutral below 80% of the cap, warning from 80%, danger at or past the cap. */
export function meterTone(value: number, max: number): MeterTone {
    if (max <= 0) return "neutral";
    const ratio = value / max;
    if (ratio >= 1) return "danger";
    if (ratio >= 0.8) return "warning";
    return "neutral";
}

export type DeadlineTone = "warning" | "danger" | null;

/** Days ahead at which a deadline turns warning. */
export const DEADLINE_WARNING_DAYS = 7;

/**
 * A deadline's tone: `danger` once it has passed, `warning` when it is {@link DEADLINE_WARNING_DAYS}
 * calendar days away or less, otherwise none. Pass `signalledElsewhere` when the row's status pill
 * already says the deadline passed («منقضی»): a deadline is signalled once, so the date goes quiet.
 */
export function deadlineTone(
    iso: string,
    reference: Date = new Date(),
    options: { signalledElsewhere?: boolean } = {},
): DeadlineTone {
    const passed = new Date(iso).getTime() < reference.getTime();
    if (passed) return options.signalledElsewhere === true ? null : "danger";
    return calendarDayDiff(iso, reference) <= DEADLINE_WARNING_DAYS ? "warning" : null;
}
