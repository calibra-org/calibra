import { PlatformOperatorAvailabilitySchema } from "#database/schema";

/**
 * An operator's «غایب» flag: while away, their open tickets go back to the team queue.
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class PlatformOperatorAvailability extends PlatformOperatorAvailabilitySchema {
    static table = "platform_operator_availability";
    static connection = "postgres_admin";
}
