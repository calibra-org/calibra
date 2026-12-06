import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import type { MemberRole } from "#authz/roles";
import { signupConfig } from "#services/platform/signup_config";

type Id = bigint | number | string;

/** One live membership of an account, with its shop. */
export interface AccountMembership {
    membershipId: number;
    role: MemberRole;
    shop: { id: number; slug: string; name: string; status: string };
}

/** How many shops an account has created against its cap, and the cap itself. */
export interface AccountShopUsage {
    used: number;
    max: number;
}

function admin(): QueryClientContract {
    return db.connection("postgres_admin");
}

/**
 * Cross-tenant reads about one account (`docs/multi-workspace.md` §3.11, §3.9). The only reader of
 * memberships across shops, so a future dedicated-database tier changes only this file (§3.12).
 * Runs on `postgres_admin` and is called only from tenant-less paths (`/staff/*`, signup, platform).
 */
export const AccountDirectory = {
    /** The account's live memberships on live (not deleted) shops, oldest shop first. */
    async memberships(
        accountId: Id,
        opts: { includeArchived?: boolean; client?: QueryClientContract } = {},
    ): Promise<AccountMembership[]> {
        const query = (opts.client ?? admin())
            .from("users as u")
            .join("tenants as t", "t.id", "u.tenant_id")
            .where("u.account_id", String(accountId))
            .whereNot("u.role", "customer")
            .whereNull("u.deleted_at")
            .whereNull("t.deleted_at")
            .orderBy("t.id", "asc")
            .select("u.id as membership_id", "u.role", "t.id as tenant_id", "t.slug", "t.name", "t.status");
        if (!opts.includeArchived) query.whereNot("t.status", "archived");
        const rows = (await query) as Array<{
            membership_id: number | string;
            role: string;
            tenant_id: number | string;
            slug: string;
            name: string;
            status: string;
        }>;
        return rows.map((row) => ({
            membershipId: Number(row.membership_id),
            role: row.role as MemberRole,
            shop: { id: Number(row.tenant_id), slug: String(row.slug), name: row.name, status: row.status },
        }));
    },

    /** The account that holds `phone` **verified**, or `null` (an unverified holder never counts). */
    async verifiedPhoneHolder(phone: string, client?: QueryClientContract): Promise<number | null> {
        const row = (await (client ?? admin())
            .from("accounts")
            .where("phone", phone)
            .whereNotNull("phone_verified_at")
            .select("id")
            .first()) as { id: number | string } | null;
        return row ? Number(row.id) : null;
    },

    /**
     * The account's shop usage (§3.9): shops it **created** (`tenants.created_by_account_id`) that are
     * live, plus the ones archived or deleted within `ACCOUNT_SHOP_COOLDOWN_DAYS`. The archive time is
     * the latest `archived` lifecycle event, else `archived_at` / `deleted_at`. `max` is
     * `accounts.max_shops` when an operator set it, else `ACCOUNT_MAX_SHOPS`. Callers that create a
     * shop count under `lockAccountShops` on their own transaction.
     */
    async shopUsage(accountId: Id, client?: QueryClientContract): Promise<AccountShopUsage> {
        const conn = client ?? admin();
        const config = signupConfig();
        const usage = (await conn.rawQuery(
            `SELECT count(*)::int AS used FROM tenants t
             WHERE t.created_by_account_id = ?
               AND (
                   (t.status <> 'archived' AND t.deleted_at IS NULL)
                   OR coalesce(
                       (SELECT max(e.occurred_at) FROM tenant_lifecycle_events e WHERE e.tenant_id = t.id AND e.kind = 'archived'),
                       t.archived_at,
                       t.deleted_at
                   ) > now() - make_interval(days => ?)
               )`,
            [String(accountId), config.accountShopCooldownDays],
        )) as { rows: Array<{ used: number }> };
        const cap = (await conn.from("accounts").where("id", String(accountId)).select("max_shops").first()) as {
            max_shops: number | null;
        } | null;
        return { used: Number(usage.rows[0]?.used ?? 0), max: cap?.max_shops ?? config.accountMaxShops };
    },
};
