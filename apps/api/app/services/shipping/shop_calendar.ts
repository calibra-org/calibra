import SettingsService from "#services/settings_service";
import { DEFAULT_WORKING_DAYS, type ShopCalendar } from "#services/shipping/delivery_estimate";

/** Settings group holding the shop's dispatch calendar (`working_days`, `holidays`). */
export const SHIPPING_SETTINGS_GROUP = "shipping";

const settings = new SettingsService();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseJson(raw: unknown): unknown {
    if (typeof raw !== "string") return raw;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

/** A stored `working_days` value as sorted unique weekdays (1–7), the default week when unset or empty. */
export function normalizeWorkingDays(raw: unknown): number[] {
    const list = parseJson(raw);
    if (!Array.isArray(list)) return [...DEFAULT_WORKING_DAYS].sort((a, b) => a - b);
    const days = [...new Set(list.map(Number).filter((day) => Number.isInteger(day) && day >= 1 && day <= 7))];
    return (days.length > 0 ? days : [...DEFAULT_WORKING_DAYS]).sort((a, b) => a - b);
}

/** A stored `holidays` value as sorted unique `YYYY-MM-DD` dates. */
export function normalizeHolidays(raw: unknown): string[] {
    const list = parseJson(raw);
    if (!Array.isArray(list)) return [];
    return [...new Set(list.filter((value): value is string => typeof value === "string" && DATE_RE.test(value)))].sort();
}

/** The current tenant's dispatch calendar (cached with the settings group). */
export async function loadShopCalendar(): Promise<ShopCalendar> {
    const group = await settings.all(SHIPPING_SETTINGS_GROUP);
    return { workingDays: normalizeWorkingDays(group.working_days), holidays: normalizeHolidays(group.holidays) };
}

/** Persist the calendar; returns whether anything changed (a same-value save writes nothing). */
export async function saveShopCalendar(next: ShopCalendar): Promise<{ calendar: ShopCalendar; changed: boolean }> {
    const current = await loadShopCalendar();
    const calendar = { workingDays: normalizeWorkingDays(next.workingDays), holidays: normalizeHolidays(next.holidays) };
    let changed = false;
    if (JSON.stringify(calendar.workingDays) !== JSON.stringify(current.workingDays)) {
        await settings.set(SHIPPING_SETTINGS_GROUP, "working_days", calendar.workingDays, "json");
        changed = true;
    }
    if (JSON.stringify(calendar.holidays) !== JSON.stringify(current.holidays)) {
        await settings.set(SHIPPING_SETTINGS_GROUP, "holidays", calendar.holidays, "json");
        changed = true;
    }
    return { calendar, changed };
}
