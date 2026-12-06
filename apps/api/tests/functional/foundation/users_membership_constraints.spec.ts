import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { AccountFactory } from "#database/factories/account_factory";
import { bootstrapRoles } from "#services/db_roles";
import { createMember } from "#tests/helpers/members";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * What the database itself guarantees about `users` since the multi-shop cutover
 * (`docs/multi-workspace.md` §3.3–3.5): a staff row is a membership (account, no credentials), a
 * customer keeps its own, `(tenant, account)` is unique, the role vocabulary is closed, and the
 * account's name follows its memberships across shops even for a role that RLS confines to one.
 */
const SECOND_TENANT_ID = 910_101;

/** Runs `fn` in a transaction that is always rolled back, so refused writes leave nothing behind. */
async function attempt(fn: (trx: TransactionClientContract) => Promise<unknown>): Promise<{ ok: boolean; constraint?: string }> {
    try {
        await db.transaction(async (trx) => {
            await fn(trx);
            throw Object.assign(new Error("rollback"), { rollback: true });
        });
    } catch (error) {
        if ((error as { rollback?: boolean }).rollback) return { ok: true };
        return { ok: false, constraint: (error as { constraint?: string }).constraint };
    }
    return { ok: true };
}

async function ensureSecondTenant(): Promise<void> {
    const plan = await db.from("plans").where("key", "starter").firstOrFail();
    await db
        .table("tenants")
        .insert({
            id: SECOND_TENANT_ID,
            slug: "members-b",
            name: "Members B",
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "default",
            currency_code: "IRR",
            primary_locale: "fa",
        })
        .onConflict("id")
        .ignore();
}

test.group("users: membership constraints", (group) => {
    group.each.setup(async () => {
        await db.from("users").where("tenant_id", SECOND_TENANT_ID).delete();
        await db.from("deleted_admins").whereIn("tenant_id", [TEST_TENANT_ID, SECOND_TENANT_ID]).delete();
        await ensureSecondTenant();
        return async () => {
            await db.from("users").where("tenant_id", SECOND_TENANT_ID).delete();
        };
    });

    test("a staff row without an account, or with an email, phone or hash, is refused", async ({ assert }) => {
        const account = await AccountFactory.create();
        const base = { tenant_id: TEST_TENANT_ID, role: "admin", locale: "fa" };

        const noAccount = await attempt((trx) => trx.table("users").insert(base));
        assert.isFalse(noAccount.ok);
        assert.equal(noAccount.constraint, "users_member_account_check");

        for (const extra of [{ email: "staff@shop.test" }, { phone: "09121234567" }, { password_hash: "x" }]) {
            const result = await attempt((trx) =>
                trx.table("users").insert({ ...base, account_id: Number(account.id), ...extra }),
            );
            assert.isFalse(result.ok, JSON.stringify(extra));
            assert.equal(result.constraint, "users_credentials_check");
        }

        const clean = await attempt((trx) => trx.table("users").insert({ ...base, account_id: Number(account.id) }));
        assert.isTrue(clean.ok);
    });

    test("a customer needs its own hash and contact, and never an account", async ({ assert }) => {
        const account = await AccountFactory.create();
        const base = { tenant_id: TEST_TENANT_ID, role: "customer", locale: "fa", email: "buyer-constraints@shop.test" };
        const noHash = await attempt((trx) => trx.table("users").insert(base));
        assert.isFalse(noHash.ok);
        assert.equal(noHash.constraint, "users_credentials_check");
        const linked = await attempt((trx) =>
            trx.table("users").insert({ ...base, password_hash: "x", account_id: Number(account.id) }),
        );
        assert.isFalse(linked.ok);
        assert.equal(linked.constraint, "users_member_account_check");
        assert.isTrue((await attempt((trx) => trx.table("users").insert({ ...base, password_hash: "x" }))).ok);
    });

    test("one membership per account per shop", async ({ assert }) => {
        const account = await AccountFactory.create();
        const row = { tenant_id: TEST_TENANT_ID, account_id: Number(account.id), role: "staff", locale: "fa" };
        const result = await attempt(async (trx) => {
            await trx.table("users").insert(row);
            await trx.table("users").insert({ ...row, role: "admin" });
        });
        assert.isFalse(result.ok);
        assert.equal(result.constraint, "users_tenant_account_unique");
        const twoShops = await attempt(async (trx) => {
            await trx.table("users").insert(row);
            await trx.table("users").insert({ ...row, tenant_id: SECOND_TENANT_ID });
        });
        assert.isTrue(twoShops.ok, "one account may belong to many shops");
    });

    test("the role vocabulary is closed", async ({ assert }) => {
        const account = await AccountFactory.create();
        const result = await attempt((trx) =>
            trx
                .table("users")
                .insert({ tenant_id: TEST_TENANT_ID, account_id: Number(account.id), role: "manager", locale: "fa" }),
        );
        assert.isFalse(result.ok);
        assert.equal(result.constraint, "users_role_check");
    });

    test("a shopper and a staff member share an email and a phone in one shop", async ({ assert }) => {
        const email = `shared-${Date.now()}@shop.test`;
        const phone = `0935${String(Date.now()).slice(-7)}`;
        await createMember({ role: "owner", email, phone });
        const result = await attempt((trx) =>
            trx
                .table("users")
                .insert({ tenant_id: TEST_TENANT_ID, role: "customer", email, phone, password_hash: "x", locale: "fa" }),
        );
        assert.isTrue(result.ok);
    });

    test("the deleted_admins trigger remembers the account's email and name on a hard delete", async ({ assert }) => {
        const member = await createMember({ role: "admin", email: `leaver-${Date.now()}@shop.test`, displayName: "Leaver" });
        const account = await db.from("accounts").where("id", Number(member.accountId)).firstOrFail();
        await db.from("users").where("id", Number(member.id)).delete();
        const tombstone = await db.from("deleted_admins").where("user_id", Number(member.id)).firstOrFail();
        assert.equal(tombstone.email, account.email);
        assert.equal(tombstone.display_name, "Leaver");
        assert.equal(Number(tombstone.tenant_id), TEST_TENANT_ID);
    });
});

test.group("users: display name sync and the runtime role", (group) => {
    group.setup(async () => {
        await bootstrapRoles(db.connection(), {
            appUser: "raayti_app",
            appPassword: "raayti_app",
            adminUser: "raayti_admin",
            adminPassword: "raayti_admin",
        });
        await ensureSecondTenant();
    });
    group.each.setup(async () => {
        await db.from("users").where("tenant_id", SECOND_TENANT_ID).delete();
    });

    test("renaming an account renames its memberships in every shop, even under raayti_app", async ({ assert }) => {
        const account = await AccountFactory.merge({ displayName: "Before" }).create();
        const now = DateTime.utc().toSQL()!;
        const [home] = await db
            .table("users")
            .insert({
                tenant_id: TEST_TENANT_ID,
                account_id: Number(account.id),
                role: "owner",
                locale: "fa",
                display_name: "Before",
                created_at: now,
                updated_at: now,
            })
            .returning(["id"]);
        const [away] = await db
            .table("users")
            .insert({
                tenant_id: SECOND_TENANT_ID,
                account_id: Number(account.id),
                role: "staff",
                locale: "fa",
                display_name: "Before",
                created_at: now,
                updated_at: now,
            })
            .returning(["id"]);

        let names: string[] = [];
        const result = await attempt(async (trx) => {
            /** The runtime role has no write grant on accounts; lend it one for this transaction only. */
            await trx.rawQuery("GRANT UPDATE (display_name) ON accounts TO raayti_app");
            await trx.rawQuery("SET LOCAL ROLE raayti_app");
            await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(TEST_TENANT_ID)]);
            await trx.rawQuery("UPDATE accounts SET display_name = 'After' WHERE id = ?", [Number(account.id)]);
            await trx.rawQuery("RESET ROLE");
            const rows = await trx.from("users").whereIn("id", [home.id, away.id]).orderBy("id").select("display_name");
            names = rows.map((row) => row.display_name as string);
        });
        assert.isTrue(result.ok, result.constraint);
        assert.deepEqual(names, ["After", "After"], "the SECURITY DEFINER sync crosses the RLS boundary");
    });

    test("raayti_app cannot read accounts.password_hash", async ({ assert }) => {
        const result = await attempt(async (trx) => {
            await trx.rawQuery("SET LOCAL ROLE raayti_app");
            await trx.rawQuery("SELECT password_hash FROM accounts LIMIT 1");
        });
        assert.isFalse(result.ok);
    });
});
