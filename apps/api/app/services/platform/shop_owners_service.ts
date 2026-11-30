import hash from "@adonisjs/core/services/hash";
import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import { adminUrlFor } from "#services/platform/admin_url";
import { generateTemporaryPassword, type OwnerCredentials } from "#services/platform/owner_credentials_service";

function admin() {
    return db.connection("postgres_admin");
}

/** `PlatformShopOwner`: one owner account of a shop, as the console lists it. */
export interface ShopOwnerRow {
    id: number;
    email: string | null;
    phone: string | null;
    display_name: string | null;
    last_login_at: string | null;
    created_at: string;
}

interface UserRow {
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

function toOwner(row: UserRow): ShopOwnerRow {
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
 * A shop's owners, managed from the platform console only (shop admins can't add or remove
 * owners). Every admin account is an owner; a shop keeps at least one. Runs on `postgres_admin`
 * (control plane, no request tenant context), so every query names the tenant explicitly.
 *
 * Removing an owner deletes the account: bearer tokens, reset/invite tokens, editor sessions and
 * notifications cascade away; a linked shopper profile is unlinked and kept; audit and history rows
 * keep the actor id and the `deleted_admins` trigger keeps the name behind it.
 */
export class ShopOwnersService {
    private async liveTenant(trx: TransactionClientContract, tenantId: number, lock = false) {
        const query = trx.from("tenants").where("id", tenantId).whereNull("deleted_at");
        if (lock) query.forUpdate();
        const tenant = await query.first();
        if (!tenant) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
        return tenant as { id: number; slug: string };
    }

    private owners(client: TransactionClientContract | ReturnType<typeof admin>, tenantId: number) {
        return client
            .from("users")
            .where("tenant_id", tenantId)
            .where("role", "admin")
            .whereNull("deleted_at")
            .orderBy("id", "asc")
            .select("id", "email", "phone", "display_name", "last_login_at", "created_at");
    }

    async list(tenantId: number): Promise<ShopOwnerRow[]> {
        const tenant = await admin().from("tenants").where("id", tenantId).first();
        if (!tenant) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
        const rows = (await this.owners(admin(), tenantId)) as UserRow[];
        return rows.map(toOwner);
    }

    /**
     * Add an owner by email with a fresh one-time password (returned once, hashed at rest). The email
     * must be free in this shop: an existing shopper account is never promoted (409).
     */
    async add(
        tenantId: number,
        input: { email: string; displayName?: string | null },
    ): Promise<{ owner: ShopOwnerRow; credentials: OwnerCredentials }> {
        const email = input.email.trim().toLowerCase();
        const password = generateTemporaryPassword();
        const passwordHash = await hash.use("scrypt").make(password);
        return admin().transaction(async (trx) => {
            const tenant = await this.liveTenant(trx, tenantId, true);
            const taken = await trx.from("users").where("tenant_id", tenantId).where("email", email).first();
            if (taken?.role === "admin")
                throw new PlatformError(409, "E_OWNER_EXISTS", "This email is already an owner of the shop");
            if (taken) throw new PlatformError(409, "E_EMAIL_IS_SHOPPER", "This email belongs to a shopper account in this shop");
            const now = DateTime.utc().toSQL()!;
            const [row] = (await trx
                .table("users")
                .insert({
                    tenant_id: tenantId,
                    email,
                    display_name: input.displayName?.trim() || null,
                    password_hash: passwordHash,
                    role: "admin",
                    locale: "fa",
                    created_at: now,
                    updated_at: now,
                })
                .returning(["id", "email", "phone", "display_name", "last_login_at", "created_at"])) as UserRow[];
            return {
                owner: toOwner(row),
                credentials: { login: email, temporary_password: password, admin_url: adminUrlFor(String(tenant.slug)) },
            };
        });
    }

    /** Delete an owner account. The last live owner of a shop can't be removed (409). */
    async remove(tenantId: number, userId: number): Promise<ShopOwnerRow> {
        return admin().transaction(async (trx) => {
            await this.liveTenant(trx, tenantId, true);
            const owners = (await this.owners(trx, tenantId)) as UserRow[];
            const target = owners.find((row) => Number(row.id) === userId);
            if (!target) throw new PlatformError(404, "E_OWNER_NOT_FOUND", "Owner not found");
            if (owners.length <= 1) {
                throw new PlatformError(409, "E_LAST_OWNER", "A shop keeps at least one owner");
            }
            await trx
                .from("customers")
                .where("tenant_id", tenantId)
                .where("user_id", userId)
                .update({ user_id: null, updated_at: DateTime.utc().toSQL()! });
            await trx.from("users").where("tenant_id", tenantId).where("id", userId).delete();
            return toOwner(target);
        });
    }
}
