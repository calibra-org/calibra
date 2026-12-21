/**
 * The published support hours in words (`docs/support.md` §1 rule 4: one set of hours, in one
 * place). The console edits the calendar, so the panel never hard-codes «شنبه تا چهارشنبه»: it
 * groups the week (Saturday first) into runs of days with the same windows. Pure.
 */

export const WEEKDAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface HoursWindow {
    start: string;
    end: string;
}

export interface HoursRun {
    from: Weekday;
    to: Weekday;
    windows: HoursWindow[];
}

function same(a: readonly HoursWindow[], b: readonly HoursWindow[]): boolean {
    return a.length === b.length && a.every((window, index) => window.start === b[index]?.start && window.end === b[index]?.end);
}

/** Consecutive open days with identical windows, in week order; closed days are left out. */
export function hoursRuns(weekly: Partial<Record<string, readonly HoursWindow[]>>): HoursRun[] {
    const runs: HoursRun[] = [];
    let previous: Weekday | null = null;
    for (const day of WEEKDAYS) {
        const windows = [...(weekly[day] ?? [])];
        const last = runs.at(-1);
        if (windows.length > 0 && last !== undefined && previous === last.to && same(last.windows, windows)) last.to = day;
        else if (windows.length > 0) runs.push({ from: day, to: day, windows });
        previous = day;
    }
    return runs;
}

/** `09:00` → `9:00`, in Persian digits for `fa`. */
export function clockLabel(value: string, locale: string): string {
    const trimmed = value.replace(/^0(\d)/, "$1");
    return locale === "fa" ? trimmed.replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)] ?? digit) : trimmed;
}
