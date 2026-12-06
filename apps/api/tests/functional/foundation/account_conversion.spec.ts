import hash from "@adonisjs/core/services/hash";
import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { test } from "@japa/runner";
import { randomUUID } from "node:crypto";

import { AccountConversionConflict, runAccountConversion } from "#database/sql/account_conversion";

/**
 * The account conversion (`docs/multi-workspace.md` §3.10) on legacy-shaped staff rows. The rows the
 * conversion reads (staff with an email, phone and hash, no account) are refused by the membership
 * CHECKs since the cutover, so each case drops those CHECKs inside one transaction, builds the legacy
 * shops, runs exactly the code the migration runs, asserts, and rolls everything back.
 */
const ROLLBACK = new Error("rollback");
const SHOP_A = 910_001;
const SHOP_B = 910_002;
const SHOP_C = 910_003;

async function inLegacyWorld(fn: (trx: TransactionClientContract) => Promise<void>): Promise<void> {
    try {
        await db.transaction(async (trx) => {
            await trx.rawQuery(
                "ALTER TABLE users DROP CONSTRAINT users_credentials_check, DROP CONSTRAINT users_member_account_check",
            );
            const plan = await trx.from("plans").where("key", "starter").firstOrFail();
            for (const [id, signup] of [
                [SHOP_A, true],
                [SHOP_B, false],
                [SHOP_C, false],
            ] as const) {
                await trx.table("tenants").insert({
                    id,
                    slug: `conv-${id}`,
                    name: `Conversion ${id}`,
                    status: "active",
                    plan_id: Number(plan.id),
                    db_tier: "shared",
                    template_key: "default",
                    currency_code: "IRR",
                    primary_locale: "fa",
                    attributes: JSON.stringify(signup ? { signup: { mode: "open" } } : {}),
                });
            }
            await fn(trx);
            throw ROLLBACK;
        });
    } catch (error) {
        if (error !== ROLLBACK) throw error;
    }
}

interface LegacyRow {
    tenant: number;
    email?: string | null;
    phone?: string | null;
    password?: string;
    lastLogin?: string | null;
    displayName?: string | null;
    deleted?: boolean;
    role?: string;
}

/** A pre-cutover staff row (`role = 'admin'` by default), credentials on the row. */
async function legacy(trx: TransactionClientContract, row: LegacyRow): Promise<number> {
    const [inserted] = await trx
        .table("users")
        .insert({
            tenant_id: row.tenant,
            email: row.email ?? null,
            phone: row.phone ?? null,
            password_hash: await hash.make(row.password ?? "Passw0rd1!"),
            role: row.role ?? "admin",
            locale: "fa",
            display_name: row.displayName ?? null,
            last_login_at: row.lastLogin ?? null,
            deleted_at: row.deleted ? new Date() : null,
        })
        .returning(["id"]);
    return Number(inserted.id);
}

async function userRow(trx: TransactionClientContract, id: number) {
    return trx.from("users").where("id", id).firstOrFail();
}

async function accountOf(trx: TransactionClientContract, userId: number) {
    const user = await userRow(trx, userId);
    return trx.from("accounts").where("id", user.account_id).firstOrFail();
}

test.group("Account conversion", () => {
    test("one email across shops becomes one account carrying the most recently used row's hash", async ({ assert }) => {
        await inLegacyWorld(async (trx) => {
            const old = await legacy(trx, {
                tenant: SHOP_A,
                email: "Sara@Shop.test",
                password: "Old-Passw0rd!",
                lastLogin: "2026-01-01T00:00:00Z",
                displayName: "Sara A",
            });
            const recent = await legacy(trx, {
                tenant: SHOP_B,
                email: "sara@shop.test",
                password: "Recent-Passw0rd!",
                lastLogin: "2026-06-01T00:00:00Z",
                displayName: "Sara B",
            });

            const counts = await runAccountConversion(trx);
            assert.equal(counts.mergedByEmail, 1);

            const a = await accountOf(trx, old);
            const b = await accountOf(trx, recent);
            assert.equal(a.id, b.id);
            assert.equal(a.email, "sara@shop.test");
            assert.isNull(a.email_verified_at, "a converted email grants nothing until proven");
            assert.isTrue(await hash.verify(a.password_hash, "Recent-Passw0rd!"));
            assert.equal(a.display_name, "Sara B");
        });
    });

    test("an email-less row joins the one email group that carries its phone", async ({ assert }) => {
        await inLegacyWorld(async (trx) => {
            const withEmail = await legacy(trx, { tenant: SHOP_A, email: "reza@shop.test", phone: "+98 912 000 1111" });
            const phoneOnly = await legacy(trx, { tenant: SHOP_B, phone: "09120001111" });
            const counts = await runAccountConversion(trx);
            assert.equal(counts.mergedByPhone, 1);
            const account = await accountOf(trx, withEmail);
            assert.equal((await accountOf(trx, phoneOnly)).id, account.id);
            assert.equal(account.phone, "09120001111");
        });
    });

    test("email-less rows group by phone into one account", async ({ assert }) => {
        await inLegacyWorld(async (trx) => {
            const a = await legacy(trx, { tenant: SHOP_A, phone: "09120008888" });
            const b = await legacy(trx, { tenant: SHOP_B, phone: "+989120008888" });
            await runAccountConversion(trx);
            const account = await accountOf(trx, a);
            assert.equal((await accountOf(trx, b)).id, account.id);
            assert.equal(account.phone, "09120008888");
            assert.isNull(account.email);
        });
    });

    test("a phone two email groups carry goes to the phone-only group that claims it", async ({ assert }) => {
        await inLegacyWorld(async (trx) => {
            const one = await legacy(trx, { tenant: SHOP_A, email: "one@shop.test", phone: "09120002222" });
            const two = await legacy(trx, { tenant: SHOP_B, email: "two@shop.test", phone: "09120002222" });
            const lonely = await legacy(trx, { tenant: SHOP_C, phone: "0912 000 2222" });

            const counts = await runAccountConversion(trx);
            assert.equal(counts.phonesDropped, 2);
            assert.isNull((await accountOf(trx, one)).phone);
            assert.isNull((await accountOf(trx, two)).phone);
            const phoneAccount = await accountOf(trx, lonely);
            assert.equal(phoneAccount.phone, "09120002222", "a phone-only group keeps its only handle");
            assert.isNull(phoneAccount.email);
        });
    });

    test("a phone two email groups carry and no phone-only group claims goes to neither", async ({ assert }) => {
        await inLegacyWorld(async (trx) => {
            const one = await legacy(trx, { tenant: SHOP_A, email: "first@shop.test", phone: "09120003333" });
            const two = await legacy(trx, { tenant: SHOP_B, email: "second@shop.test", phone: "09120003333" });
            await runAccountConversion(trx);
            assert.isNull((await accountOf(trx, one)).phone);
            assert.isNull((await accountOf(trx, two)).phone);
        });
    });

    test("two rows of one shop landing on one account abort the conversion, naming them", async ({ assert }) => {
        await inLegacyWorld(async (trx) => {
            const first = await legacy(trx, { tenant: SHOP_A, email: "dup@shop.test", phone: "09120009999" });
            const second = await legacy(trx, { tenant: SHOP_A, phone: "+98 912 000 9999", deleted: true });
            const error = await runAccountConversion(trx).then(
                () => null,
                (err: unknown) => err,
            );
            assert.instanceOf(error, AccountConversionConflict);
            assert.deepEqual((error as AccountConversionConflict).rows, [{ tenantId: SHOP_A, userIds: [first, second] }]);
            assert.include((error as Error).message, String(SHOP_A));
        });
    });

    test("roles: the lowest-id live admin per shop becomes owner, the rest stay admin; soft-deleted rows link", async ({
        assert,
    }) => {
        await inLegacyWorld(async (trx) => {
            const deletedFirst = await legacy(trx, { tenant: SHOP_B, email: "gone@shop.test", deleted: true });
            const firstLive = await legacy(trx, { tenant: SHOP_B, email: "boss@shop.test" });
            const second = await legacy(trx, { tenant: SHOP_B, email: "helper@shop.test" });

            await runAccountConversion(trx);
            const gone = await userRow(trx, deletedFirst);
            assert.equal(gone.role, "admin");
            assert.isNotNull(gone.account_id, "a removed member still links, so its history names an account");
            assert.equal((await userRow(trx, firstLive)).role, "owner");
            assert.equal((await userRow(trx, second)).role, "admin");
        });
    });

    test("created_by_account_id is stamped for signup shops only", async ({ assert }) => {
        await inLegacyWorld(async (trx) => {
            const signupOwner = await legacy(trx, { tenant: SHOP_A, email: "signup@shop.test" });
            await legacy(trx, { tenant: SHOP_B, email: "console@shop.test" });
            await runAccountConversion(trx);
            const a = await trx.from("tenants").where("id", SHOP_A).firstOrFail();
            const b = await trx.from("tenants").where("id", SHOP_B).firstOrFail();
            assert.equal(Number(a.created_by_account_id), Number((await userRow(trx, signupOwner)).account_id));
            assert.isNull(b.created_by_account_id);
        });
    });

    test("phone_verified_at comes only from a completed signup of one of the group's shops", async ({ assert }) => {
        await inLegacyWorld(async (trx) => {
            await trx.table("signups").insert({
                idempotency_key: randomUUID(),
                phone: "09120004444",
                slug: `conv-${SHOP_A}`,
                tenant_id: SHOP_A,
                status: "completed",
            });
            await trx.table("signups").insert({
                idempotency_key: randomUUID(),
                phone: "09120005555",
                slug: `conv-${SHOP_C}`,
                tenant_id: SHOP_C,
                status: "completed",
            });
            const verified = await legacy(trx, { tenant: SHOP_A, email: "proved@shop.test", phone: "09120004444" });
            const elsewhere = await legacy(trx, { tenant: SHOP_B, email: "typed@shop.test", phone: "09120005555" });
            await runAccountConversion(trx);
            assert.isNotNull((await accountOf(trx, verified)).phone_verified_at);
            const typed = await accountOf(trx, elsewhere);
            assert.equal(typed.phone, "09120005555");
            assert.isNull(typed.phone_verified_at, "another shop's signup proves nothing for this account");
        });
    });

    test("every staff row ends linked with no credentials; staff tokens and reset tokens are gone", async ({ assert }) => {
        await inLegacyWorld(async (trx) => {
            const ids = [
                await legacy(trx, { tenant: SHOP_A, email: "a@shop.test", phone: "09120006666" }),
                await legacy(trx, { tenant: SHOP_B, phone: "09120007777" }),
                await legacy(trx, { tenant: SHOP_C, email: "c@shop.test", deleted: true }),
            ];
            const [shopper] = await trx
                .table("users")
                .insert({ tenant_id: SHOP_A, email: "buyer@shop.test", password_hash: "x", role: "customer", locale: "fa" })
                .returning(["id"]);
            for (const id of [...ids, Number(shopper.id)]) {
                await trx.table("auth_access_tokens").insert({
                    tokenable_id: id,
                    type: "auth_token",
                    hash: randomUUID().replaceAll("-", ""),
                    abilities: JSON.stringify(["*"]),
                });
                await trx.table("password_reset_tokens").insert({
                    user_id: id,
                    token_hash: randomUUID().replaceAll("-", ""),
                    purpose: "reset",
                    expires_at: new Date(Date.now() + 3_600_000),
                    created_at: new Date(),
                    updated_at: new Date(),
                });
            }

            await runAccountConversion(trx);
            for (const id of ids) {
                const row = await userRow(trx, id);
                assert.isNotNull(row.account_id);
                assert.isNull(row.email);
                assert.isNull(row.phone);
                assert.isNull(row.password_hash);
            }
            assert.lengthOf(await trx.from("auth_access_tokens").whereIn("tokenable_id", ids), 0);
            assert.lengthOf(await trx.from("password_reset_tokens").whereIn("user_id", ids), 0);
            assert.lengthOf(await trx.from("auth_access_tokens").where("tokenable_id", shopper.id), 1, "shoppers keep theirs");
            const kept = await trx.from("users").where("id", shopper.id).firstOrFail();
            assert.equal(kept.email, "buyer@shop.test", "shopper rows are never touched");
            const strays = await trx
                .from("users")
                .whereNot("role", "customer")
                .where((q) =>
                    q.whereNull("account_id").orWhereNotNull("password_hash").orWhereNotNull("email").orWhereNotNull("phone"),
                )
                .count("* as n")
                .first();
            assert.equal(Number(strays?.n), 0);
        });
    });
});
