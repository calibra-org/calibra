import { test } from "@japa/runner";
import { randomUUID } from "node:crypto";

import User from "#models/user";
import env from "#start/env";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, staffBearer } from "#tests/helpers/members";
import { dropStaffShops, ensureShop, STAFF_SHOPS } from "#tests/helpers/staff";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const SUBSCRIBE = "/__transmit/subscribe";

/**
 * Opens a real event stream for `uid` against the test server (a subscribe needs a live stream) and
 * answers its status plus a closer. The stream stays open until `close()`.
 */
async function openStream(uid: string, token: string, tenant: string = TEST_TENANT_SLUG) {
    const controller = new AbortController();
    const base = `http://${env.get("HOST")}:${env.get("PORT")}`;
    const res = await fetch(`${base}/__transmit/events?uid=${uid}`, {
        headers: { authorization: `Bearer ${token}`, "x-raayti-tenant": tenant },
        signal: controller.signal,
    });
    return {
        status: res.status,
        close: () => {
            controller.abort();
            res.body?.cancel().catch(() => undefined);
        },
    };
}

/**
 * The Transmit routes are gated by membership (`docs/multi-workspace.md` §2.4): the staff guard on the
 * shop named by `X-Raayti-Tenant`, then a channel's own `authorize` callback.
 */
test.group("events / transmit auth", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        await dropStaffShops();
        await ensureShop(STAFF_SHOPS.a);
        return () => dropStaffShops();
    });

    test("a member subscribes to their own bell, never to a teammate's", async ({ client, assert }) => {
        const member = await createMember({ email: "bell@transmit.test", role: "staff" });
        const teammate = await createMember({ email: "mate@transmit.test", role: "admin" });
        const token = await staffBearer(member);
        const uid = randomUUID();
        const stream = await openStream(uid, token);
        try {
            assert.equal(stream.status, 200);
            const own = await client
                .post(SUBSCRIBE)
                .bearerToken(token)
                .json({ uid, channel: `notifications/${TEST_TENANT_ID}/${member.id}` });
            own.assertStatus(204);
            const other = await client
                .post(SUBSCRIBE)
                .bearerToken(token)
                .json({ uid, channel: `notifications/${TEST_TENANT_ID}/${teammate.id}` });
            other.assertStatus(400);
        } finally {
            stream.close();
        }
    });

    test("the event stream itself needs a membership of the named shop", async ({ assert }) => {
        const member = await createMember({ email: "bell@transmit.test", role: "staff" });
        const token = await staffBearer(member);
        const foreign = await openStream(randomUUID(), token, STAFF_SHOPS.a.slug);
        foreign.close();
        assert.equal(foreign.status, 404);
        const anonymous = await openStream(randomUUID(), "nope");
        anonymous.close();
        assert.equal(anonymous.status, 401);
    });

    test("a non-member gets the shared 404, a shopper and an anonymous caller 401", async ({ client, assert }) => {
        const member = await createMember({ email: "bell@transmit.test" });
        const token = await staffBearer(member);
        const foreign = await client
            .post(SUBSCRIBE)
            .header("X-Raayti-Tenant", STAFF_SHOPS.a.slug)
            .bearerToken(token)
            .json({ uid: randomUUID(), channel: `notifications/${STAFF_SHOPS.a.id}/${member.id}` });
        foreign.assertStatus(404);
        assert.equal(foreign.body().errors[0].code, "E_TENANT_NOT_FOUND");

        const shopper = await User.create({
            tenantId: TEST_TENANT_ID,
            role: "customer",
            email: "shopper@transmit.test",
            passwordHash: "Passw0rd1!",
            locale: "fa",
        } as Partial<User>);
        const oat = (await User.accessTokens.create(shopper)).value!.release();
        (await client.post(SUBSCRIBE).bearerToken(oat).json({ uid: randomUUID(), channel: "imports/1" })).assertStatus(401);
        (await client.post(SUBSCRIBE).json({ uid: randomUUID(), channel: "imports/1" })).assertStatus(401);
    });
});
