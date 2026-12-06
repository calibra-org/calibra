import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";
import type { DateTime } from "luxon";

import type { MemberRole } from "#authz/roles";
import { ACCOUNT_APP_COLUMNS } from "#database/sql/account_grants";
import { TeamErrors } from "#exceptions/team_error";
import Account from "#models/account";
import { AccountDirectory } from "#services/accounts/account_directory";
import { invalidateAccountView } from "#services/accounts/account_profile_service";
import { AccountService } from "#services/accounts/account_service";
import { generateTemporaryPassword } from "#services/accounts/temporary_password";
import { toLatinDigits } from "#services/messaging/phone";
import { PlatformAudit } from "#services/platform/platform_audit";
import { signupConfig } from "#services/platform/signup_config";

type Id = bigint | number | string;

/**
 * What the console reads of an account: the runtime role's public columns plus the cap, the last
 * sign-in and the timestamps. Never the password hash.
 */
const CONSOLE_ACCOUNT_COLUMNS = [...ACCOUNT_APP_COLUMNS, "max_shops", "last_login_at", "created_at", "updated_at"];

/** An `Account` query on `postgres_admin` with the console's columns. */
export function consoleAccountQuery() {
    return Account.query({ client: db.connection("postgres_admin") }).select(CONSOLE_ACCOUNT_COLUMNS);
}

function admin(): QueryClientContract {
    return db.connection("postgres_admin");
}

function iso(value: DateTime | null | undefined): string | null {
    return value ? value.toUTC().toISO() : null;
}

/** `PlatformAccount`: one global account as the console's list shows it (never a credential). */
export interface PlatformAccountRow {
    id: number;
    email: string | null;
    phone: string | null;
    display_name: string | null;
    locale: string;
    email_verified: boolean;
    phone_verified: boolean;
    deactivated: boolean;
    shop_count: number;
    max_shops: number | null;
    last_login_at: string | null;
    created_at: string;
}

/** `PlatformAccountDetail`: the account, every membership (closed shops too) and its shop usage. */
export interface PlatformAccountDetail extends PlatformAccountRow {
    memberships: Array<{
        membership_id: number;
        role: MemberRole;
        shop: { id: number; slug: string; name: string; status: string };
    }>;
    shops: { used: number; max: number; max_override: number | null; default_max: number; cooldown_days: number };
}

type Searchable = { where: (callback: (builder: any) => void) => unknown };

/**
 * Email (contains), phone digits (Persian digits folded, separators dropped, `+98`/`98` → `0`) or the
 * account's name.
 */
export function applyAccountSearch(builder: Searchable, q: string | undefined): void {
    if (!q) return;
    const digits = toLatinDigits(q).replace(/[\s\-+().]/g, "");
    builder.where((b: any) => {
        b.whereILike("email", `%${q}%`).orWhereILike("display_name", `%${q}%`);
        if (/^\d{3,}$/.test(digits)) b.orWhere("phone", "like", `%${digits.replace(/^98/, "")}%`);
    });
}

/** Live memberships per account (`users` rows that are not customers, on shops that are not deleted). */
async function shopCounts(ids: number[]): Promise<Map<number, number>> {
    if (ids.length === 0) return new Map();
    const rows = (await admin()
        .from("users as u")
        .join("tenants as t", "t.id", "u.tenant_id")
        .whereIn("u.account_id", ids.map(String))
        .whereNot("u.role", "customer")
        .whereNull("u.deleted_at")
        .whereNull("t.deleted_at")
        .whereNot("t.status", "archived")
        .groupBy("u.account_id")
        .select("u.account_id", admin().raw("count(*)::int as n"))) as Array<{ account_id: number | string; n: number }>;
    return new Map(rows.map((row) => [Number(row.account_id), Number(row.n)]));
}

function toRow(account: Account, shopCount: number): PlatformAccountRow {
    return {
        id: Number(account.id),
        email: account.email ? String(account.email) : null,
        phone: account.phone,
        display_name: account.displayName,
        locale: account.locale,
        email_verified: account.emailVerifiedAt !== null,
        phone_verified: account.phoneVerifiedAt !== null,
        deactivated: account.deactivatedAt !== null,
        shop_count: shopCount,
        max_shops: account.maxShops,
        last_login_at: iso(account.lastLoginAt),
        created_at: iso(account.createdAt)!,
    };
}

async function loadAccount(accountId: Id): Promise<Account> {
    const id = Number(accountId);
    if (!Number.isSafeInteger(id) || id <= 0) throw TeamErrors.accountNotFound();
    const account = await consoleAccountQuery().where("id", String(id)).first();
    if (!account) throw TeamErrors.accountNotFound();
    return account;
}

/**
 * Global accounts from the console (`docs/multi-workspace.md` §5.1, "Console → Accounts"): find a
 * person, see every shop they belong to and how many they created against their cap, raise or reset
 * the cap, deactivate / reactivate, and reset the password (one-time, signs out of every shop). Reads
 * and writes run on `postgres_admin`; the password goes through `AccountService.setPassword`, the only
 * password writer. Every change is a platform audit row (`account.*`, never the secret); a same-value
 * PATCH writes nothing.
 */
export const AccountAdminService = {
    /** Rows for an already-paginated page of accounts. */
    async rows(accounts: Account[]): Promise<PlatformAccountRow[]> {
        const counts = await shopCounts(accounts.map((a) => Number(a.id)));
        return accounts.map((account) => toRow(account, counts.get(Number(account.id)) ?? 0));
    },

    async show(accountId: Id): Promise<PlatformAccountDetail> {
        const account = await loadAccount(accountId);
        const [row] = await this.rows([account]);
        const memberships = await AccountDirectory.memberships(account.id, { includeArchived: true });
        const usage = await AccountDirectory.shopUsage(account.id);
        const config = signupConfig();
        return {
            ...row,
            memberships: memberships.map((m) => ({ membership_id: m.membershipId, role: m.role, shop: m.shop })),
            shops: {
                used: usage.used,
                max: usage.max,
                max_override: account.maxShops,
                default_max: config.accountMaxShops,
                cooldown_days: config.accountShopCooldownDays,
            },
        };
    },

    /**
     * `max_shops` (a number overrides `ACCOUNT_MAX_SHOPS`, `null` returns to it) and `deactivated`.
     * Answers the detail and whether anything changed.
     */
    async update(
        ctx: HttpContext,
        accountId: Id,
        input: { max_shops?: number | null; deactivated?: boolean },
    ): Promise<{ account: PlatformAccountDetail; changed: boolean }> {
        const account = await loadAccount(accountId);
        let changed = false;
        if (input.max_shops !== undefined && input.max_shops !== account.maxShops) {
            await admin()
                .from("accounts")
                .where("id", String(account.id))
                .update({ max_shops: input.max_shops, updated_at: new Date() });
            await PlatformAudit.record(ctx, {
                action: "account.max_shops",
                entityKind: "account",
                entityId: Number(account.id),
                payload: { from: account.maxShops, to: input.max_shops },
            });
            changed = true;
        }
        if (input.deactivated !== undefined && input.deactivated !== (account.deactivatedAt !== null)) {
            if (input.deactivated) await AccountService.deactivate(account.id);
            else await AccountService.reactivate(account.id);
            await PlatformAudit.record(ctx, {
                action: input.deactivated ? "account.deactivate" : "account.reactivate",
                entityKind: "account",
                entityId: Number(account.id),
                payload: {},
            });
            changed = true;
        }
        if (changed) await invalidateAccountView([account.id]);
        return { account: await this.show(account.id), changed };
    },

    /**
     * A new random password, answered once. `setPassword` signs the account out of every shop and
     * device and burns its reset links. A deactivated account is refused (reactivate first).
     */
    async resetCredentials(ctx: HttpContext, accountId: Id, reason: string): Promise<{ temporary_password: string }> {
        const account = await loadAccount(accountId);
        if (account.deactivatedAt) throw TeamErrors.accountDeactivated();
        const password = generateTemporaryPassword();
        await AccountService.setPassword(account.id, password, { reason: "password" });
        await PlatformAudit.record(ctx, {
            action: "account.reset_credentials",
            entityKind: "account",
            entityId: Number(account.id),
            payload: { reason },
        });
        await invalidateAccountView([account.id]);
        return { temporary_password: password };
    },
};
