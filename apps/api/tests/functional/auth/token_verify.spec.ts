import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import Customer from "#models/customer";
import User from "#models/user";
import { flushLastUsedWrites, resetLastUsedWrites } from "#services/auth/access_tokens_provider";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { makeUser } from "#tests/helpers/members";
import { fixedStatementCount, recordStatements, requestStatements } from "#tests/helpers/statements";
import { TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const PROFILE = "/api/v1/admin/profile";

async function createOwner() {
    const user = await makeUser({ email: "owner@raayti.dev", passwordHash: "Passw0rd1!", role: "owner", locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "O", lastName: "W", countryDefault: "IR" });
    const token = await User.accessTokens.create(user);
    return { user, token, bearer: token.value!.release() };
}

async function lastUsedAt(tokenId: { toString(): string }): Promise<Date | null> {
    const row = await db.from("auth_access_tokens").where("id", tokenId.toString()).select("last_used_at").first();
    return row?.last_used_at ?? null;
}

/**
 * Access-token verification on a tenant request (docs/performance-round-2.md, D1 and D2): the read
 * rides the request transaction, so concurrent requests never wait on a second pool connection,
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

    test("a signed-in tenant request runs at most five fixed statements", async ({ client, assert }) => {
        const { bearer } = await createOwner();
        await client.get(PROFILE).header("Authorization", `Bearer ${bearer}`).header("X-Raayti-Tenant", TEST_TENANT_SLUG);
        await flushLastUsedWrites();

        const { result, statements } = await recordStatements(() =>
            client.get(PROFILE).header("Authorization", `Bearer ${bearer}`).header("X-Raayti-Tenant", TEST_TENANT_SLUG),
        );
        result.assertStatus(200);
        const own = requestStatements(statements);
        assert.isAtMost(fixedStatementCount(own), 5);
        assert.notExists(
            statements.find((sql) => /^update "auth_access_tokens"/i.test(sql)),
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
        });
        assert.lengthOf(
            statements.filter((sql) => /^update "auth_access_tokens" set "last_used_at"/i.test(sql)),
            1,
        );
        assert.isNotNull(await lastUsedAt(token.identifier));
    });

    test("a revoked token is refused on the very next request", async ({ client }) => {
        const { bearer } = await createOwner();
        const auth = (request: ReturnType<typeof client.get>) =>
            request.header("Authorization", `Bearer ${bearer}`).header("X-Raayti-Tenant", TEST_TENANT_SLUG);

        (await auth(client.get(PROFILE))).assertStatus(200);
        const logout = await client.post("/api/v1/auth/logout").header("Authorization", `Bearer ${bearer}`);
        logout.assertStatus(200);
        (await auth(client.get(PROFILE))).assertStatus(401);
    });
});
