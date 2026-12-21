import { SupportIncidentSchema } from "#database/schema";

/**
 * A platform incident «اختلال»: shown as the admin banner while not resolved; linked tickets get its updates.
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportIncident extends SupportIncidentSchema {
    static table = "support_incidents";
    static connection = "postgres_admin";
}
