import hash from "@adonisjs/core/services/hash";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import { AccountFactory } from "#database/factories/account_factory";
import User from "#models/user";
import { AccountService } from "#services/accounts/account_service";
import { createMember } from "#tests/helpers/members";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * `AccountService.setPassword` / `deactivate` (`docs/multi-workspace.md` §3.5): the only writers of an
 * account's credential state. One person, many shops, so both act across every membership.
 */
const SECOND_TENANT_ID = 910_201;

function admin() {
    return db.connection("postgres_admin");
}

async function ensureSecondTenant(): Promise<void> {
    const plan = await admin().from("plans").where("key", "starter").firstOrFail();
    await admin()
        .table("tenants")
        .insert({
            id: SECOND_TENANT_ID,
            slug: "credentials-b",
            name: "Credentials B",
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

/** An account that belongs to two shops, with two `act_` tokens, a live reset token and an editor session per shop. */
async function personInTwoShops() {
    const account = await AccountFactory.create();
    const accountId = Number(account.id);
    const memberships: number[] = [];
    for (const [tenantId, role] of [
        [TEST_TENANT_ID, "owner"],
        [SECOND_TENANT_ID, "staff"],
    ] as const) {
        const [row] = await admin()
            .table("users")
            .insert({ tenant_id: tenantId, account_id: accountId, role, locale: "fa" })
            .returning(["id"]);
        memberships.push(Number(row.id));
        await admin()
            .table("composer_sessions")
            .insert({
                tenant_id: tenantId,
                user_id: Number(row.id),
                token_hash: randomUUID().replaceAll("-", ""),
                template_key: "bazaar",
                idle_expires_at: DateTime.utc().plus({ hours: 1 }).toSQL(),
                absolute_expires_at: DateTime.utc().plus({ hours: 8 }).toSQL(),
            });
    }
    const tokens: number[] = [];
    for (let i = 0; i < 2; i += 1) {
        const [row] = await admin()
            .table("account_access_tokens")
            .insert({ tokenable_id: accountId, type: "auth_token", hash: randomUUID().replaceAll("-", ""), abilities: '["*"]' })
            .returning(["id"]);
        tokens.push(Number(row.id));
    }
    await admin()
        .table("password_reset_tokens")
        .insert({
            account_id: accountId,
            token_hash: randomUUID().replaceAll("-", ""),
            purpose: "reset",
            expires_at: DateTime.utc().plus({ hours: 1 }).toSQL(),
            created_at: DateTime.utc().toSQL(),
            updated_at: DateTime.utc().toSQL(),
        });
    return { accountId, memberships, tokens };
}

/** One membership `oat_` token per membership (the pre-staff-guard admin session). */
async function mintMembershipTokens(memberships: number[]): Promise<void> {
    const users = (await User.query({ client: admin() }).whereIn("id", memberships)) as User[];
    for (const user of users) await User.accessTokens.create(user);
}

async function membershipTokenCount(memberships: number[]): Promise<number> {
    const rows = await admin().from("auth_access_tokens").whereIn("tokenable_id", memberships);
    return rows.length;
}

async function liveSessions(userIds: number[]): Promise<number> {
    const rows = await admin().from("composer_sessions").whereIn("user_id", userIds).whereNull("revoked_at");
    return rows.length;
}

test.group("Account credentials", (group) => {
    group.setup(() => ensureSecondTenant());
    group.each.setup(async () => {
        await admin().from("composer_sessions").whereIn("tenant_id", [TEST_TENANT_ID, SECOND_TENANT_ID]).delete();
        await admin().from("users").where("tenant_id", SECOND_TENANT_ID).delete();
    });

    test("setPassword stores one hash that verifies (never hashed twice)", async ({ assert }) => {
        const { accountId } = await personInTwoShops();
        await AccountService.setPassword(accountId, "Fresh-Passw0rd!");
        const row = await admin().from("accounts").where("id", accountId).firstOrFail();
        assert.isTrue(await hash.verify(row.password_hash, "Fresh-Passw0rd!"));
        assert.isFalse(await hash.verify(row.password_hash, "Passw0rd1!"));
    });

    test("setPassword keeps only keepTokenId, burns reset tokens and revokes editor sessions in every shop", async ({
        assert,
    }) => {
        const { accountId, memberships, tokens } = await personInTwoShops();
        await AccountService.setPassword(accountId, "Fresh-Passw0rd!", { keepTokenId: tokens[0] });

        const left = await admin().from("account_access_tokens").where("tokenable_id", accountId).select("id");
        assert.deepEqual(
            left.map((row) => Number(row.id)),
            [tokens[0]],
        );
        const unused = await admin().from("password_reset_tokens").where("account_id", accountId).whereNull("used_at");
        assert.lengthOf(unused, 0);
        assert.equal(await liveSessions(memberships), 0);
        const reasons = await admin().from("composer_sessions").whereIn("user_id", memberships).select("revoked_reason");
        assert.isTrue(reasons.every((row) => row.revoked_reason === "password"));
    });

    test("setPassword without keepTokenId signs the account out everywhere", async ({ assert }) => {
        const { accountId, memberships } = await personInTwoShops();
        await mintMembershipTokens(memberships);
        const bystander = await createMember({ role: "owner" });
        await User.accessTokens.create(bystander);
        await AccountService.setPassword(accountId, "Fresh-Passw0rd!");
        assert.lengthOf(await admin().from("account_access_tokens").where("tokenable_id", accountId), 0);
        assert.equal(await membershipTokenCount(memberships), 0, "every membership token of the account dies");
        assert.equal(await membershipTokenCount([Number(bystander.id)]), 1, "another account keeps its session");
    });

    test("deactivate stamps the account, deletes its tokens and revokes every editor session", async ({ assert }) => {
        const { accountId, memberships } = await personInTwoShops();
        await mintMembershipTokens(memberships);
        await AccountService.deactivate(accountId);
        const row = await admin().from("accounts").where("id", accountId).firstOrFail();
        assert.isNotNull(row.deactivated_at);
        assert.lengthOf(await admin().from("account_access_tokens").where("tokenable_id", accountId), 0);
        assert.equal(await membershipTokenCount(memberships), 0);
        assert.equal(await liveSessions(memberships), 0);
        const memberRows = await admin().from("users").whereIn("id", memberships).whereNull("deleted_at");
        assert.lengthOf(memberRows, 2, "memberships stay for an operator to reassign");
    });

    test("a membership token minted after deactivation is refused by the admin", async ({ client, assert }) => {
        const { accountId, memberships } = await personInTwoShops();
        const owner = (await User.query({ client: admin() }).where("id", memberships[0]).firstOrFail()) as User;
        (await client.get("/api/v1/admin/profile").withGuard("api").loginAs(owner)).assertStatus(200);

        await AccountService.deactivate(accountId);
        const res = await client.get("/api/v1/admin/profile").withGuard("api").loginAs(owner);
        res.assertStatus(403);
        assert.equal(res.body().code, "E_FORBIDDEN_ADMIN");
    });
});
