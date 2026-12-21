import { SupportIncidentUpdateSchema } from "#database/schema";

/**
 * One posted update of an incident (broadcast to its linked tickets).
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportIncidentUpdate extends SupportIncidentUpdateSchema {
    static table = "support_incident_updates";
    static connection = "postgres_admin";
}
