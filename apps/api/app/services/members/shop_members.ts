import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import { MEMBER_ROLES, type MemberRole, ROLE_RANK } from "#authz/roles";
import { maybeTenantContext } from "#services/tenant_context";

type Id = bigint | number | string;

/** A live membership of a shop with the account contacts the callers need (never a credential). */
export interface ShopMember {
    userId: number;
    accountId: number;
    role: MemberRole;
    displayName: string | null;
    email: string | null;
    phone: string | null;
    locale: string;
}

interface MemberRow {
    user_id: number | string;
    account_id: number | string;
    role: string;
    display_name: string | null;
    email: string | null;
    phone: string | null;
    locale: string | null;
}

/**
 * The request transaction when there is one (a tenant request must never wait on a second pool
 * connection while it holds its own), else `postgres_admin`.
 */
function admin(): QueryClientContract {
    return maybeTenantContext()?.trx ?? db.connection("postgres_admin");
}

function toMember(row: MemberRow): ShopMember {
    return {
        userId: Number(row.user_id),
        accountId: Number(row.account_id),
        role: row.role as MemberRole,
        displayName: row.display_name,
        email: row.email,
        phone: row.phone,
        locale: row.locale ?? "fa",
    };
}

/** Member roles ranked at or above `min`. */
function rolesFrom(min: MemberRole): MemberRole[] {
    return MEMBER_ROLES.filter((role) => ROLE_RANK[role] >= ROLE_RANK[min]);
}

/**
 * Who belongs to a shop (`docs/multi-workspace.md` §3.6). Every site that used to pick "the
 * lowest-id admin" asks {@link ShopMembers.primaryOwner}; every count of owners or staff goes
 * through {@link ShopMembers.countOwners} / {@link ShopMembers.countMembers}.
 *
 * Every query filters `tenant_id` explicitly, so it is correct on `postgres_admin` (BYPASSRLS), on
 * the request transaction under RLS, and in the superuser test suite. Account contacts are joined
 * with the columns the runtime role may read only. Pass `client` to ride a transaction (a
 * provisioning / signup one); the default is the request transaction when one is open, else
 * `postgres_admin`.
 */
export const ShopMembers = {
    /**
     * Live members at or above `min` (default every member), lowest membership id first, with their
     * account's contacts.
     */
    async members(tenantId: Id, opts: { min?: MemberRole; client?: QueryClientContract } = {}): Promise<ShopMember[]> {
        const client = opts.client ?? admin();
        const rows = (await client
            .from("users as u")
            .join("accounts as a", "a.id", "u.account_id")
            .where("u.tenant_id", String(tenantId))
            .whereIn("u.role", rolesFrom(opts.min ?? "staff"))
            .whereNull("u.deleted_at")
            .orderBy("u.id", "asc")
            .select(
                "u.id as user_id",
                "u.account_id",
                "u.role",
                client.raw("coalesce(u.display_name, a.display_name) as display_name"),
                "a.email",
                "a.phone",
                "a.locale",
            )) as MemberRow[];
        return rows.map(toMember);
    },

    /** The live owners of a shop, lowest membership id first. */
    async owners(tenantId: Id, client?: QueryClientContract): Promise<ShopMember[]> {
        return this.members(tenantId, { min: "owner", client });
    },

    /**
     * The shop's primary owner: the live owner with the lowest membership id. Deterministic, and it
     * moves naturally on an ownership transfer (the old owner is demoted). Used for the billing email
     * and trial SMS fallbacks, the impersonation default and the console's owner card. `null` only for
     * a shop with no owner, which the last-owner rule prevents once a shop is provisioned.
     */
    async primaryOwner(tenantId: Id, client?: QueryClientContract): Promise<ShopMember | null> {
        const [first] = await this.owners(tenantId, client);
        return first ?? null;
    },

    /**
     * Live owners of a shop, optionally leaving one membership out (the target of a demotion or
     * removal). Callers that can reduce the owner count take the tenant advisory lock first
     * ({@link lockTenantMemberships}) and count inside it.
     */
    async countOwners(tenantId: Id, opts: { excludingUserId?: Id; client?: QueryClientContract } = {}): Promise<number> {
        const query = (opts.client ?? admin())
            .from("users")
            .where("tenant_id", String(tenantId))
            .where("role", "owner")
            .whereNull("deleted_at");
        if (opts.excludingUserId !== undefined) query.whereNot("id", String(opts.excludingUserId));
        const row = (await query.count("* as total").first()) as { total: number | string } | null;
        return Number(row?.total ?? 0);
    },

    /** Live members of a shop at or above `min` (default every member role). */
    async countMembers(tenantId: Id, opts: { min?: MemberRole; client?: QueryClientContract } = {}): Promise<number> {
        const row = (await (opts.client ?? admin())
            .from("users")
            .where("tenant_id", String(tenantId))
            .whereIn("role", rolesFrom(opts.min ?? "staff"))
            .whereNull("deleted_at")
            .count("* as total")
            .first()) as { total: number | string } | null;
        return Number(row?.total ?? 0);
    },

    /** The live membership of `accountId` in a shop, or `null`. */
    async membershipOf(
        tenantId: Id,
        accountId: Id,
        client?: QueryClientContract,
    ): Promise<{ userId: number; role: MemberRole } | null> {
        const row = (await (client ?? admin())
            .from("users")
            .where("tenant_id", String(tenantId))
            .where("account_id", String(accountId))
            .whereIn("role", MEMBER_ROLES as unknown as string[])
            .whereNull("deleted_at")
            .select("id", "role")
            .first()) as { id: number | string; role: string } | null;
        return row ? { userId: Number(row.id), role: row.role as MemberRole } : null;
    },
};

/**
 * Takes the shop's membership lock for the rest of `client`'s transaction
 * (`pg_advisory_xact_lock(hashtextextended('raayti.memberships.tenant:' || tenant_id, 0))`). Every
 * write that can reduce the owner count takes it, re-reads its target, then counts the other owners.
 * The key is prefixed so the tenant and account lock spaces never collide.
 */
export async function lockTenantMemberships(client: QueryClientContract, tenantId: Id): Promise<void> {
    await client.rawQuery("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [
        `raayti.memberships.tenant:${String(tenantId)}`,
    ]);
}

/**
 * Takes the account's shop-creation lock for the rest of `client`'s transaction
 * (`raayti.accounts.shops:<id>`): the cap count and the new shop's insert happen under it, so two
 * concurrent creates by one account cannot both pass the cap.
 */
export async function lockAccountShops(client: QueryClientContract, accountId: Id): Promise<void> {
    await client.rawQuery("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [`raayti.accounts.shops:${String(accountId)}`]);
}
