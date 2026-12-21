import { SupportFeatureRequestSchema } from "#database/schema";

/**
 * A feature-request tracker entry «درخواست قابلیت»: linked tickets are its +1s; shipping it notifies them.
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportFeatureRequest extends SupportFeatureRequestSchema {
    static table = "support_feature_requests";
    static connection = "postgres_admin";
}
