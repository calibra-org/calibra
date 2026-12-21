import { SupportBusinessCalendarSchema } from "#database/schema";

/**
 * The support business calendar (one row, id 1): weekly Tehran hours, the half-day end, and which system seed sets have run.
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportBusinessCalendar extends SupportBusinessCalendarSchema {
    static table = "support_business_calendar";
    static connection = "postgres_admin";
}
