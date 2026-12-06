import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";

import type { StaffMessage } from "#services/accounts/staff_delivery";
import { truncatePhase03Tables } from "#tests/helpers/db";

/** The `postgres_admin` connection (team tables are read across shops in assertions). */
export function admin() {
    return db.connection("postgres_admin");
}

/** Clean team state: memberships, accounts, audit rows and every invitation. */
export async function resetTeam(): Promise<void> {
    await admin().from("invitations").delete();
    await truncatePhase03Tables();
}

/** A fresh `rat_` proof for the account behind `bearer` (the password is the helpers' default). */
export async function reauthToken(client: ApiClient, bearer: string, password = "Passw0rd1!"): Promise<string> {
    const res = await client.post("/api/v1/staff/auth/reauth").bearerToken(bearer).json({ password });
    res.assertStatus(200);
    return res.body().data.reauth_token as string;
}

/** The invitation token mailed to `email` (the last one), from captured staff messages. */
export function invitationTokenFor(messages: StaffMessage[], email: string): string {
    const hit = [...messages].reverse().find((m) => m.kind === "invitation" && m.to === email);
    if (!hit || hit.kind !== "invitation") throw new Error(`no invitation was mailed to ${email}`);
    return hit.token;
}

/** Live member count of `role` in a shop. */
export async function liveRoleCount(tenantId: number, role: string): Promise<number> {
    const row = await admin()
        .from("users")
        .where("tenant_id", tenantId)
        .where("role", role)
        .whereNull("deleted_at")
        .count("* as n")
        .first();
    return Number(row?.n ?? 0);
}

/** Audit rows of `action` in a shop. */
export async function auditCount(tenantId: number, action: string): Promise<number> {
    const row = await admin()
        .from("admin_audit_log")
        .where("tenant_id", tenantId)
        .where("action", action)
        .count("* as n")
        .first();
    return Number(row?.n ?? 0);
}
