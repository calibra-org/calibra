import { SignupSchema } from "#database/schema";

/** Ledger statuses: a created shop, or a create that rolled back (with its `error_code`). */
export const SIGNUP_STATUSES = ["completed", "failed"] as const;
export type SignupStatus = (typeof SIGNUP_STATUSES)[number];

/**
 * One self-serve signup attempt, keyed by its `Idempotency-Key`: the funnel and replay ledger
 * (global control-plane data, no RLS). `tenant_id` is the created shop, not a scope: the model is
 * read and written on the `postgres_admin` connection only, outside any tenant context.
 */
export default class Signup extends SignupSchema {
    static table = "signups";
    static connection = "postgres_admin";
}
