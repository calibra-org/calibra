import { DateTime } from "luxon";

import SettingsService from "#services/settings_service";

/**
 * Zone the quiet-hours window is evaluated in. Iran has used a fixed UTC+03:30 all year since
 * daylight saving was abolished (last DST period ended 2022-09-21; IANA tzdata 2022b+ encodes
 * `Asia/Tehran` without DST from 2023 on). We keep the IANA zone rather than a hard-coded
 * `UTC+3:30` so a future change ships with a tzdata update; `quiet_hours.spec.ts` pins the
 * current offset so a stale ICU build fails the suite instead of shifting the window by an hour.
 */
export const QUIET_HOURS_TIMEZONE = "Asia/Tehran";

/** Settings keys (storage group `notifications`). */
export const QUIET_HOURS_KEYS = {
    enabled: "quiet_hours_enabled",
    start: "quiet_hours_start",
    end: "quiet_hours_end",
} as const;

export interface QuietHoursConfig {
    enabled: boolean;
    /** Local `HH:MM` (24h) when the window opens. */
    start: string;
    /** Local `HH:MM` (24h) when held messages are released. */
    end: string;
}

/** Default for every shop: on, 22:00 → 08:00 Tehran time. */
export const QUIET_HOURS_DEFAULTS: QuietHoursConfig = { enabled: true, start: "22:00", end: "08:00" };

export const HH_MM_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

function toMinutes(value: string): number | null {
    if (!HH_MM_RE.test(value)) return null;
    const [h, m] = value.split(":").map(Number);
    return h * 60 + m;
}

/**
 * When a non-urgent SMS created at `now` may go out: `null` when `now` is outside the window (send
 * immediately), otherwise the window's end as a UTC instant.
 *
 * The window is `[start, end)` in local time. `start > end` crosses midnight (22:00–08:00:
 * 23:30 releases at 08:00 the next day, 03:00 releases at 08:00 the same day); `start < end` is a
 * same-day window; `start == end` or a disabled/invalid config never holds.
 */
export function quietHoursRelease(now: DateTime, config: QuietHoursConfig): DateTime | null {
    if (!config.enabled) return null;
    const start = toMinutes(config.start);
    const end = toMinutes(config.end);
    if (start === null || end === null || start === end) return null;

    const local = now.setZone(QUIET_HOURS_TIMEZONE);
    const minute = local.hour * 60 + local.minute;
    const crossesMidnight = start > end;
    const inside = crossesMidnight ? minute >= start || minute < end : minute >= start && minute < end;
    if (!inside) return null;

    const releaseDay = crossesMidnight && minute >= start ? local.plus({ days: 1 }) : local;
    return releaseDay.set({ hour: Math.floor(end / 60), minute: end % 60, second: 0, millisecond: 0 }).toUTC();
}

/** The active shop's quiet-hours setting (tenant context required), defaults applied per key. */
export async function readQuietHours(): Promise<QuietHoursConfig> {
    const values = await new SettingsService().all("notifications");
    const enabled = values[QUIET_HOURS_KEYS.enabled];
    const start = values[QUIET_HOURS_KEYS.start];
    const end = values[QUIET_HOURS_KEYS.end];
    return {
        enabled: typeof enabled === "boolean" ? enabled : QUIET_HOURS_DEFAULTS.enabled,
        start: typeof start === "string" && HH_MM_RE.test(start) ? start : QUIET_HOURS_DEFAULTS.start,
        end: typeof end === "string" && HH_MM_RE.test(end) ? end : QUIET_HOURS_DEFAULTS.end,
    };
}
