import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

/** OTP rows (and the verification tokens on them) are kept 30 days (05 §3.4). */
export const SIGNUP_VERIFICATION_RETENTION_DAYS = 30;
/** The signup ledger is kept 13 months, so a year-on-year funnel still has its first month. */
export const SIGNUP_LEDGER_RETENTION_MONTHS = 13;
/** Handoff codes live 120 seconds; a day of spent or expired rows is plenty for an investigation. */
export const SIGNUP_HANDOFF_RETENTION_DAYS = 1;

export interface SignupPruneResult {
    verifications: number;
    signups: number;
    handoffs: number;
}

/**
 * Drops expired signup data on `postgres_admin` (BYPASSRLS, so the tenant-scoped handoff table is
 * swept across every shop in one statement). A `signups` row that outlives its verification keeps
 * its funnel facts: the foreign key falls back to null.
 */
export async function pruneSignupData(now: DateTime = DateTime.utc()): Promise<SignupPruneResult> {
    const admin = db.connection("postgres_admin");
    const verifications = await admin
        .from("signup_verifications")
        .where("created_at", "<", now.minus({ days: SIGNUP_VERIFICATION_RETENTION_DAYS }).toSQL()!)
        .delete();
    const signups = await admin
        .from("signups")
        .where("created_at", "<", now.minus({ months: SIGNUP_LEDGER_RETENTION_MONTHS }).toSQL()!)
        .delete();
    const handoffs = await admin
        .from("signup_handoff_tokens")
        .where("expires_at", "<", now.minus({ days: SIGNUP_HANDOFF_RETENTION_DAYS }).toSQL()!)
        .delete();
    return { verifications: Number(verifications), signups: Number(signups), handoffs: Number(handoffs) };
}
