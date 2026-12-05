import { SignupSchema } from "#database/schema";

/** Ledger statuses: a created shop, or a create that rolled back (with its `error_code`). */
export const SIGNUP_STATUSES = ["completed", "failed"] as const;
export type SignupStatus = (typeof SIGNUP_STATUSES)[number];

/** Column widths of `signups.slug` / `signups.phone` (migration `1750043000000`). */
export const SIGNUP_LEDGER_SLUG_MAX = 40;
export const SIGNUP_LEDGER_PHONE_MAX = 16;

/**
 * The `slug` / `phone` values a ledger row may carry. A failed attempt is recorded with what the
 * visitor sent, which can be longer than the columns (a 60-character slug answered `too_long`, a
 * malformed phone); writing it raw would make the ledger insert throw and turn a clean 422 into a
 * 500 that loses the funnel row. Every ledger write goes through this.
 */
export function ledgerFields(input: { slug: string; phone: string }): { slug: string; phone: string } {
    return {
        slug: input.slug.trim().slice(0, SIGNUP_LEDGER_SLUG_MAX),
        phone: input.phone.trim().slice(0, SIGNUP_LEDGER_PHONE_MAX),
    };
}

/**
 * One self-serve signup attempt, keyed by its `Idempotency-Key`: the funnel and replay ledger
 * (global control-plane data, no RLS). `tenant_id` is the created shop, not a scope: the model is
 * read and written on the `postgres_admin` connection only, outside any tenant context.
 */
export default class Signup extends SignupSchema {
    static table = "signups";
    static connection = "postgres_admin";
}
