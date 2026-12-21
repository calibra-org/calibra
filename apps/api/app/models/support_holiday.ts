import { SupportHolidaySchema } from "#database/schema";

/**
 * A day off on the support calendar (`fixed` Solar Hijri, `lunar` moon-sighted, or `custom`); `half_day` keeps the morning.
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportHoliday extends SupportHolidaySchema {
    static table = "support_holidays";
    static connection = "postgres_admin";
}
