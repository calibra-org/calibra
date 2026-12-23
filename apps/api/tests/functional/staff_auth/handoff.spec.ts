import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";
import { createHash, randomBytes } from "node:crypto";

import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember } from "#tests/helpers/members";
import { dropStaffShops, ensureShop, STAFF_SHOPS } from "#tests/helpers/staff";
import { TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const EXCHANGE = "/api/v1/staff/auth/handoff/exchange";
const admin = () => db.connection("postgres_admin");

/** A raw `sgh_` code stored (as its sha256) for a membership of `tenantId`. */
async function seedCode(tenantId: number, userId: number, expiresInSeconds = 120): Promise<string> {
    const code = `sgh_${randomBytes(32).toString("base64url")}`;
    const now = DateTime.utc();
    await admin()
        .table("signup_handoff_tokens")
        .insert({
            tenant_id: tenantId,
            user_id: userId,
            token_hash: createHash("sha256").update(code, "utf8").digest("hex"),
            created_at: now.toJSDate(),
            expires_at: now.plus({ seconds: expiresInSeconds }).toJSDate(),
        });
    return code;
}

/**
 * The signup handoff on the account surface (`docs/multi-workspace.md` §5.1): the `sgh_` code is
 * global (no shop header needed) and yields an account token for the account that proved the phone.
 */
test.group("staff auth / signup handoff", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        await admin().from("signup_handoff_tokens").delete();
        await dropStaffShops();
        await ensureShop(STAFF_SHOPS.a);
        return async () => {
            await admin().from("signup_handoff_tokens").delete();
            await dropStaffShops();
        };
    });

    test("a fresh code signs the owner in once, with the shop and every membership", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@handoff.test", phone: "09121112233", tenantId: STAFF_SHOPS.a.id });
        await createMember({ email: "owner@handoff.test", role: "staff" });
        const code = await seedCode(STAFF_SHOPS.a.id, Number(owner.id));

        const res = await client.post(EXCHANGE).header("X-Raayti-Tenant", "").json({ code });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.match(data.token.value, /^act_/);
        assert.equal(data.shop.slug, STAFF_SHOPS.a.slug);
        assert.isTrue(data.new_shop);
        assert.include(data.owner_phone_masked, "*");
        assert.sameMembers(
            data.memberships.map((m: { shop: { slug: string } }) => m.shop.slug),
            [STAFF_SHOPS.a.slug, TEST_TENANT_SLUG],
        );
        const audit = await admin()
            .from("admin_audit_log")
            .where("tenant_id", STAFF_SHOPS.a.id)
            .where("action", "auth.signup_handoff")
            .first();
        assert.exists(audit);

        const replay = await client.post(EXCHANGE).json({ code });
        replay.assertStatus(410);
        assert.equal(replay.body().errors[0].code, "E_SIGNUP_HANDOFF_EXPIRED");
    });

    test("an expired code is 410, an unknown one 404, a malformed one 404", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@handoff.test", tenantId: STAFF_SHOPS.a.id });
        const expired = await seedCode(STAFF_SHOPS.a.id, Number(owner.id), -5);
        (await client.post(EXCHANGE).json({ code: expired })).assertStatus(410);
        const unknown = await client.post(EXCHANGE).json({ code: `sgh_${randomBytes(32).toString("base64url")}` });
        unknown.assertStatus(404);
        assert.equal(unknown.body().errors[0].code, "E_SIGNUP_HANDOFF_INVALID");
        (await client.post(EXCHANGE).json({ code: "nope" })).assertStatus(404);
    });

    test("a prefetch answers 204 and spends nothing", async ({ client }) => {
        const owner = await createMember({ email: "owner@handoff.test", tenantId: STAFF_SHOPS.a.id });
        const code = await seedCode(STAFF_SHOPS.a.id, Number(owner.id));
        (await client.post(EXCHANGE).header("Sec-Purpose", "prefetch").json({ code })).assertStatus(204);
        (await client.post(EXCHANGE).json({ code })).assertStatus(200);
    });

    test("a staff member enters an older shop, which is not announced as new", async ({ client, assert }) => {
        const staff = await createMember({ email: "s@handoff.test", tenantId: STAFF_SHOPS.a.id, role: "staff" });
        await admin()
            .from("tenants")
            .where("id", STAFF_SHOPS.a.id)
            .update({ created_at: new Date(Date.now() - 3_600_000) });
        const res = await client.post(EXCHANGE).json({ code: await seedCode(STAFF_SHOPS.a.id, Number(staff.id)) });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isFalse(res.body().data.new_shop);
    });

    test("a membership that was removed, or is on a deactivated account, is refused", async ({ client }) => {
        const removed = await createMember({ email: "r@handoff.test", tenantId: STAFF_SHOPS.a.id });
        await admin().from("users").where("id", Number(removed.id)).update({ deleted_at: new Date() });
        (await client.post(EXCHANGE).json({ code: await seedCode(STAFF_SHOPS.a.id, Number(removed.id)) })).assertStatus(403);

        const off = await createMember({ email: "d@handoff.test", tenantId: STAFF_SHOPS.a.id, role: "admin" });
        await admin().from("accounts").where("id", Number(off.accountId)).update({ deactivated_at: new Date() });
        (await client.post(EXCHANGE).json({ code: await seedCode(STAFF_SHOPS.a.id, Number(off.id)) })).assertStatus(403);
    });
});
