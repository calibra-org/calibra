import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import { AccountUnverified } from "#exceptions/provisioning_errors";
import { invalidateAccountView } from "#services/accounts/account_profile_service";
import { AccountService } from "#services/accounts/account_service";
import { revokeUserSessions } from "#services/composer/session_service";
import { lockTenantMemberships, ShopMembers } from "#services/members/shop_members";
import { adminShopUrl } from "#services/platform/admin_url";
import type { OwnerCredentials } from "#services/platform/owner_credentials_service";

function admin() {
    return db.connection("postgres_admin");
}

/** `PlatformShopOwner`: one owner membership of a shop, with its account's contacts. */
export interface ShopOwnerRow {
    id: number;
    email: string | null;
    phone: string | null;
    display_name: string | null;
    last_login_at: string | null;
    created_at: string;
}

interface OwnerQueryRow {
    id: number | string;
    email: string | null;
    phone: string | null;
    display_name: string | null;
    last_login_at: Date | string | null;
    created_at: Date | string;
}

function iso(value: Date | string | null): string | null {
    if (value === null) return null;
    return value instanceof Date ? DateTime.fromJSDate(value).toUTC().toISO()! : DateTime.fromISO(String(value)).toUTC().toISO()!;
}

function toOwner(row: OwnerQueryRow): ShopOwnerRow {
    return {
        id: Number(row.id),
        email: row.email ?? null,
        phone: row.phone ?? null,
        display_name: row.display_name ?? null,
        last_login_at: iso(row.last_login_at),
        created_at: iso(row.created_at)!,
    };
}

/**
 * A shop's owners as the console manages them until its Members panel replaces this surface
 * (`docs/multi-workspace.md` §5.1). Owners are `role = 'owner'` memberships linked to a global
 * account; contacts come from the account. Runs on `postgres_admin` (control plane, no request
 * tenant context), so every query names the tenant explicitly.
 *
 * Adding attaches an account whose email is **verified** (409 `E_ACCOUNT_UNVERIFIED` for an
 * unverified match) or creates one with a one-time password. Removal is soft (`deleted_at`), under the
 * shop's membership lock, and never leaves the shop without a live owner (409 `E_LAST_OWNER`).
 */
export class ShopOwnersService {
    private async liveTenant(trx: TransactionClientContract, tenantId: number, lock = false) {
        const query = trx.from("tenants").where("id", tenantId).whereNull("deleted_at");
        if (lock) query.forUpdate();
        const tenant = await query.first();
        if (!tenant) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
        return tenant as { id: number; slug: string };
    }

    private owners(client: QueryClientContract, tenantId: number) {
        return client
            .from("users as u")
            .join("accounts as a", "a.id", "u.account_id")
            .where("u.tenant_id", tenantId)
            .where("u.role", "owner")
            .whereNull("u.deleted_at")
            .orderBy("u.id", "asc")
            .select(
                "u.id",
                "a.email",
                "a.phone",
                client.raw("coalesce(u.display_name, a.display_name) as display_name"),
                "u.last_login_at",
                "u.created_at",
            );
    }

    async list(tenantId: number): Promise<ShopOwnerRow[]> {
        const tenant = await admin().from("tenants").where("id", tenantId).first();
        if (!tenant) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
        const rows = (await this.owners(admin(), tenantId)) as OwnerQueryRow[];
        return rows.map(toOwner);
    }

    /**
     * Makes the account behind `email` an owner of the shop. A verified account is attached (its
     * password is never touched, so `credentials` is `null`); a new account gets a one-time password,
     * returned once. An existing membership is promoted (or a removed one restored) instead of a
     * second row; a live owner already holding the email → 409 `E_OWNER_EXISTS`.
     */
    async add(
        tenantId: number,
        input: { email: string; displayName?: string | null },
    ): Promise<{ owner: ShopOwnerRow; credentials: OwnerCredentials | null }> {
        const email = input.email.trim().toLowerCase();
        return admin().transaction(async (trx) => {
            const tenant = await this.liveTenant(trx, tenantId, true);
            /** Already an owner here: say so, whether or not that account has verified its email yet. */
            const owning = await trx
                .from("users as u")
                .join("accounts as a", "a.id", "u.account_id")
                .where("u.tenant_id", tenantId)
                .where("u.role", "owner")
                .whereNull("u.deleted_at")
                .where("a.email", email)
                .first();
            if (owning) throw new PlatformError(409, "E_OWNER_EXISTS", "This email is already an owner of the shop");
            const account = await AccountService.resolveForOperator(trx, { email, displayName: input.displayName }).catch(
                (error: unknown) => {
                    if (error instanceof AccountUnverified) {
                        throw new PlatformError(409, "E_ACCOUNT_UNVERIFIED", "This email belongs to an unverified account");
                    }
                    throw error;
                },
            );
            const existing = (await trx
                .from("users")
                .where("tenant_id", tenantId)
                .where("account_id", account.accountId)
                .select("id", "role", "deleted_at")
                .first()) as { id: number | string; role: string; deleted_at: Date | null } | null;
            const now = DateTime.utc().toSQL()!;
            let membershipId: number;
            if (existing) {
                await trx.from("users").where("id", existing.id).update({ role: "owner", deleted_at: null, updated_at: now });
                membershipId = Number(existing.id);
            } else {
                const [row] = (await trx
                    .table("users")
                    .insert({
                        tenant_id: tenantId,
                        account_id: account.accountId,
                        role: "owner",
                        display_name: input.displayName?.trim() || null,
                        locale: account.locale,
                        created_at: now,
                        updated_at: now,
                    })
                    .returning(["id"])) as Array<{ id: number | string }>;
                membershipId = Number(row.id);
            }
            const [owner] = (await this.owners(trx, tenantId).where("u.id", membershipId)) as OwnerQueryRow[];
            const credentials = account.generatedPassword
                ? {
                      login: email,
                      temporary_password: account.generatedPassword,
                      admin_url: adminShopUrl(String(tenant.slug)),
                  }
                : null;
            trx.after("commit", () => invalidateAccountView([account.accountId]));
            return { owner: toOwner(owner), credentials };
        });
    }

    /**
     * Removes an owner membership (soft: `deleted_at`, so audit, saved views and actor names keep
     * resolving from the row). Under the shop's membership lock the target is re-read and the other
     * live owners counted; the last one → 409 `E_LAST_OWNER`. The member's editor sessions are revoked
     * after commit. The account itself lives on (it may belong to other shops).
     */
    async remove(tenantId: number, userId: number): Promise<ShopOwnerRow> {
        const removed = await admin().transaction(async (trx) => {
            await this.liveTenant(trx, tenantId, true);
            await lockTenantMemberships(trx, tenantId);
            const [target] = (await this.owners(trx, tenantId).where("u.id", userId)) as OwnerQueryRow[];
            if (!target) throw new PlatformError(404, "E_OWNER_NOT_FOUND", "Owner not found");
            if ((await ShopMembers.countOwners(tenantId, { excludingUserId: userId, client: trx })) === 0) {
                throw new PlatformError(409, "E_LAST_OWNER", "A shop keeps at least one owner");
            }
            const now = DateTime.utc().toSQL()!;
            const affected = await trx
                .from("users")
                .where("tenant_id", tenantId)
                .where("id", userId)
                .whereNull("deleted_at")
                .update({ deleted_at: now, updated_at: now });
            if (Number(affected) !== 1) throw new PlatformError(404, "E_OWNER_NOT_FOUND", "Owner not found");
            await trx.from("auth_access_tokens").where("tokenable_id", userId).delete();
            const removedAccount = (await trx.from("users").where("id", userId).select("account_id").first()) as {
                account_id: number | string | null;
            } | null;
            trx.after("commit", () => invalidateAccountView([removedAccount?.account_id]));
            return toOwner(target);
        });
        await revokeUserSessions(tenantId, userId, "user_disabled");
        return removed;
    }
}
