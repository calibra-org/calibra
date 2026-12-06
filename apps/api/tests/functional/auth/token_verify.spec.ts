import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import Account from "#models/account";
import { flushLastUsedWrites, resetLastUsedWrites } from "#services/auth/access_tokens_provider";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember } from "#tests/helpers/members";
import { fixedStatementCount, recordStatements, requestStatements } from "#tests/helpers/statements";
import { TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const PROFILE = "/api/v1/admin/membership";

/** An owner membership of the test shop and a global account token (`act_`) for its account. */
async function createOwner() {
    const user = await createMember({ email: "owner@raayti.dev", password: "Passw0rd1!", role: "owner" });
    const account = await Account.findOrFail(user.accountId);
    const token = await Account.accessTokens.create(account);
    return { user, token, bearer: token.value!.release() };
}

async function lastUsedAt(tokenId: { toString(): string }): Promise<Date | null> {
    const row = await db
        .connection("postgres_admin")
        .from("account_access_tokens")
        .where("id", tokenId.toString())
        .select("last_used_at")
        .first();
    return row?.last_used_at ?? null;
}

/**
 * Access-token verification on a tenant request (docs/performance-round-2.md, D1 and D2), for the
 * staff guard's account tokens (`docs/multi-workspace.md` §2.3): the token, account and membership
 * reads ride the request transaction, so concurrent requests never wait on a second pool connection,
 * and `last_used_at` is written at most once a minute per token, off the request's path.
 */
test.group("access token verification", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        resetLastUsedWrites();
    });

    test("twice the pool's size of concurrent signed-in tenant requests all succeed", async ({ client, assert }) => {
        const { bearer } = await createOwner();
        const poolMax = Number(db.connection("postgres").getWriteClient().client.pool.max);
        const responses = await Promise.all(
            Array.from({ length: poolMax * 2 }, () =>
                client.get(PROFILE).header("Authorization", `Bearer ${bearer}`).header("X-Raayti-Tenant", TEST_TENANT_SLUG),
            ),
        );
        assert.deepEqual(
            responses.map((response) => response.status()),
            responses.map(() => 200),
        );
    }).timeout(30_000);

    test("a signed-in admin request runs at most six fixed statements", async ({ client, assert }) => {
        const { bearer } = await createOwner();
        await client.get(PROFILE).header("Authorization", `Bearer ${bearer}`).header("X-Raayti-Tenant", TEST_TENANT_SLUG);
        await flushLastUsedWrites();

        const { result, statements } = await recordStatements(() =>
            client.get(PROFILE).header("Authorization", `Bearer ${bearer}`).header("X-Raayti-Tenant", TEST_TENANT_SLUG),
        );
        result.assertStatus(200);
        const own = requestStatements(statements);
        assert.equal(fixedStatementCount(own), 6);
        assert.notExists(
            statements.find((sql) => /^update "account_access_tokens"/i.test(sql)),
            "a token used a moment ago is not written again",
        );
    });

    test("last_used_at is written once for a burst of requests, and only after the secret verified", async ({
        client,
        assert,
    }) => {
        const { token, bearer } = await createOwner();
        assert.isNull(await lastUsedAt(token.identifier));

        const wrongSecret = `${bearer.slice(0, -4)}AAAA`;
        const refused = await client
            .get(PROFILE)
            .header("Authorization", `Bearer ${wrongSecret}`)
            .header("X-Raayti-Tenant", TEST_TENANT_SLUG);
        refused.assertStatus(401);
        await flushLastUsedWrites();
        assert.isNull(await lastUsedAt(token.identifier), "a wrong secret never bumps last_used_at");

        const { statements } = await recordStatements(async () => {
            await Promise.all(
                Array.from({ length: 5 }, () =>
                    client.get(PROFILE).header("Authorization", `Bearer ${bearer}`).header("X-Raayti-Tenant", TEST_TENANT_SLUG),
                ),
            );
            await flushLastUsedWrites();
        }, ["postgres", "postgres_admin"]);
        assert.lengthOf(
            statements.filter((sql) => /^update "account_access_tokens" set "last_used_at"/i.test(sql)),
            1,
        );
        assert.isNotNull(await lastUsedAt(token.identifier));
    });

    test("a revoked token is refused on the very next request", async ({ client }) => {
        const { bearer } = await createOwner();
        const auth = (request: ReturnType<typeof client.get>) =>
            request.header("Authorization", `Bearer ${bearer}`).header("X-Raayti-Tenant", TEST_TENANT_SLUG);

        (await auth(client.get(PROFILE))).assertStatus(200);
        const logout = await client.post("/api/v1/staff/auth/logout").header("Authorization", `Bearer ${bearer}`);
        logout.assertStatus(200);
        (await auth(client.get(PROFILE))).assertStatus(401);
    });
});
