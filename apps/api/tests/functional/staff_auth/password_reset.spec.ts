import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { adminOrigin, adminUrlFor } from "#services/platform/admin_url";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, memberAccountId, staffBearer } from "#tests/helpers/members";
import { captureStaffMessages } from "#tests/helpers/staff";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const FORGOT = "/api/v1/staff/auth/password/forgot";
const RESET = "/api/v1/staff/auth/password/reset";
const admin = () => db.connection("postgres_admin");

/** Lets the fire-and-forget reset mail land before the spec reads the sink. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

/** Account password reset (`docs/multi-workspace.md` §5.1). */
test.group("staff auth / password reset", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
    });

    test("forgot answers the same 202 for a known and an unknown email; only the account gets a link", async ({
        client,
        assert,
    }) => {
        const capture = captureStaffMessages();
        try {
            await createMember({ email: "known@reset.test" });
            const known = await client.post(FORGOT).header("X-Raayti-Tenant", "").json({ email: "KNOWN@reset.test" });
            const unknown = await client.post(FORGOT).json({ email: "unknown@reset.test" });
            known.assertStatus(202);
            known.assertAgainstApiSpec();
            assert.deepEqual(known.body(), unknown.body());
            await settle();
            const sent = capture.messages.filter((m) => m.kind === "reset");
            assert.lengthOf(sent, 1);
            assert.equal(sent[0]!.to, "known@reset.test");
            if (sent[0]!.kind === "reset") assert.include(sent[0]!.url, "/reset-password?token=");
        } finally {
            capture.restore();
        }
    });

    test("the link sets a new password once and signs every session out", async ({ client, assert }) => {
        const capture = captureStaffMessages();
        try {
            const member = await createMember({ email: "known@reset.test" });
            await admin().from("accounts").where("id", Number(member.accountId)).update({ email_verified_at: null });
            const session = await staffBearer(member);
            (await client.post(FORGOT).json({ email: "known@reset.test" })).assertStatus(202);
            await settle();
            const message = capture.messages.find((m) => m.kind === "reset");
            if (!message || message.kind !== "reset") throw new Error("no reset link");

            const weak = await client.post(RESET).json({ token: message.token, password: "short" });
            weak.assertStatus(422);
            const ok = await client.post(RESET).json({ token: message.token, password: "Brandnew123" });
            ok.assertStatus(200);
            ok.assertAgainstApiSpec();
            (await client.get("/api/v1/staff/me").bearerToken(session)).assertStatus(401);
            (
                await client.post("/api/v1/staff/auth/login").json({ email: "known@reset.test", password: "Brandnew123" })
            ).assertStatus(200);
            const account = await admin().from("accounts").where("id", Number(member.accountId)).first();
            assert.isNotNull(account.email_verified_at);

            const again = await client.post(RESET).json({ token: message.token, password: "Another123" });
            again.assertStatus(422);
            assert.equal(again.body().errors[0].code, "E_STAFF_RESET_INVALID");
        } finally {
            capture.restore();
        }
    });

    test("until the single admin host lands, the link opens a shop admin the account belongs to", async ({ client, assert }) => {
        const capture = captureStaffMessages();
        try {
            await createMember({ email: "member@reset.test" });
            await memberAccountId({ email: "shopless@reset.test" });
            (await client.post(FORGOT).json({ email: "member@reset.test" })).assertStatus(202);
            (await client.post(FORGOT).json({ email: "shopless@reset.test" })).assertStatus(202);
            await settle();
            const urlFor = (to: string) => {
                const message = capture.messages.find((m) => m.kind === "reset" && m.to === to);
                if (!message || message.kind !== "reset") throw new Error(`no reset link for ${to}`);
                return new URL(message.url);
            };
            const shop = await admin().from("tenants").where("id", TEST_TENANT_ID).select("slug").first();
            assert.equal(urlFor("member@reset.test").origin, new URL(adminUrlFor(shop.slug)).origin);
            assert.equal(urlFor("member@reset.test").pathname, "/reset-password");
            assert.equal(urlFor("shopless@reset.test").origin, new URL(adminOrigin()).origin);
            assert.notEqual(urlFor("shopless@reset.test").host, "admin.raayti.com");
        } finally {
            capture.restore();
        }
    });

    test("a token that was never issued is refused", async ({ client, assert }) => {
        const res = await client.post(RESET).json({ token: "a".repeat(64), password: "Brandnew123" });
        res.assertStatus(422);
        assert.equal(res.body().errors[0].code, "E_STAFF_RESET_INVALID");
    });
});
