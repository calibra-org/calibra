import hash from "@adonisjs/core/services/hash";
import { test } from "@japa/runner";

import AdminAuditLog from "#models/admin_audit_log";
import User from "#models/user";
import { truncatePhase03Tables } from "#tests/helpers/db";

const URL = "/api/v1/admin/profile";
const PASSWORD = "Passw0rd1!";

async function createAdmin(email = "admin@calibra.dev") {
    return User.create({ email, passwordHash: PASSWORD, role: "admin", locale: "fa" });
}

test.group("/api/v1/admin/profile", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
    });

    test("GET requires authentication", async ({ client }) => {
        const res = await client.get(URL);
        res.assertStatus(401);
    });

    test("GET is forbidden for non-admins", async ({ client }) => {
        const shopper = await User.create({ email: "shopper@calibra.dev", passwordHash: PASSWORD, role: "customer" });
        const res = await client.get(URL).withGuard("api").loginAs(shopper);
        res.assertStatus(403);
    });

    test("GET returns the signed-in admin's profile", async ({ client, assert }) => {
        const admin = await createAdmin();
        const res = await client.get(URL).withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.email, "admin@calibra.dev");
        assert.isNull(res.body().data.display_name);
        assert.notProperty(res.body().data, "password_hash");
    });

    test("PATCH updates display name, email, phone and locale", async ({ client, assert }) => {
        const admin = await createAdmin();
        const res = await client
            .patch(URL)
            .withGuard("api")
            .loginAs(admin)
            .json({ display_name: "Sara Admin", email: "Sara@Calibra.dev", phone: "09121234567", locale: "en" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.display_name, "Sara Admin");
        assert.equal(data.email, "sara@calibra.dev");
        assert.equal(data.phone, "+989121234567");
        assert.equal(data.locale, "en");
        const audit = await AdminAuditLog.query().where("action", "admin.profile.updated").first();
        assert.isNotNull(audit);
    });

    test("PATCH clears display name and phone with null", async ({ client, assert }) => {
        const admin = await createAdmin();
        admin.merge({ displayName: "Old", phone: "+989121111111" });
        await admin.save();
        const res = await client.patch(URL).withGuard("api").loginAs(admin).json({ display_name: null, phone: null });
        res.assertStatus(200);
        assert.isNull(res.body().data.display_name);
        assert.isNull(res.body().data.phone);
    });

    test("same-value PATCH is a no-op without an audit row", async ({ client, assert }) => {
        const admin = await createAdmin();
        const res = await client
            .patch(URL)
            .withGuard("api")
            .loginAs(admin)
            .json({ email: "ADMIN@calibra.dev", locale: "fa", display_name: "" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const audits = await AdminAuditLog.query().where("action", "admin.profile.updated");
        assert.lengthOf(audits, 0);
    });

    test("PATCH rejects an email another account of the shop holds", async ({ client }) => {
        const admin = await createAdmin();
        await createAdmin("taken@calibra.dev");
        const res = await client.patch(URL).withGuard("api").loginAs(admin).json({ email: "taken@calibra.dev" });
        res.assertStatus(409);
    });

    test("PATCH rejects an invalid email", async ({ client }) => {
        const admin = await createAdmin();
        const res = await client.patch(URL).withGuard("api").loginAs(admin).json({ email: "not-an-email" });
        res.assertStatus(422);
    });
});

test.group("/api/v1/admin/profile/password", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
    });

    test("requires authentication", async ({ client }) => {
        const res = await client.post(`${URL}/password`).json({});
        res.assertStatus(401);
    });

    test("rejects a wrong current password", async ({ client }) => {
        const admin = await createAdmin();
        const res = await client
            .post(`${URL}/password`)
            .withGuard("api")
            .loginAs(admin)
            .json({ current_password: "wrong", password: "N3wPassword!", password_confirmation: "N3wPassword!" });
        res.assertStatus(422);
    });

    test("rejects a mismatched confirmation", async ({ client }) => {
        const admin = await createAdmin();
        const res = await client
            .post(`${URL}/password`)
            .withGuard("api")
            .loginAs(admin)
            .json({ current_password: PASSWORD, password: "N3wPassword!", password_confirmation: "different" });
        res.assertStatus(422);
    });

    test("changes the password and revokes other sessions", async ({ client, assert }) => {
        const admin = await createAdmin();
        await User.accessTokens.create(admin);
        await User.accessTokens.create(admin);

        const res = await client
            .post(`${URL}/password`)
            .withGuard("api")
            .loginAs(admin)
            .json({ current_password: PASSWORD, password: "N3wPassword!", password_confirmation: "N3wPassword!" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.revoked_sessions, 2);

        const fresh = await User.findOrFail(admin.id);
        assert.isTrue(await hash.verify(fresh.passwordHash, "N3wPassword!"));
        const remaining = await User.accessTokens.all(fresh);
        assert.lengthOf(remaining, 1);
    });

    test("keeps other sessions when asked to", async ({ client, assert }) => {
        const admin = await createAdmin();
        await User.accessTokens.create(admin);
        const res = await client.post(`${URL}/password`).withGuard("api").loginAs(admin).json({
            current_password: PASSWORD,
            password: "N3wPassword!",
            password_confirmation: "N3wPassword!",
            revoke_other_sessions: false,
        });
        res.assertStatus(200);
        assert.equal(res.body().data.revoked_sessions, 0);
        assert.lengthOf(await User.accessTokens.all(admin), 2);
    });
});
