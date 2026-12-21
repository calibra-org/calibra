import { SupportStatSchema } from "#database/schema";

/**
 * The daily median first-response time per priority (14 days) behind the shop's expected-reply phrase.
 *
 * Global control-plane table (no RLS): read and written on `postgres_admin` only.
 */
export default class SupportStat extends SupportStatSchema {
    static table = "support_stats";
    static connection = "postgres_admin";
}
