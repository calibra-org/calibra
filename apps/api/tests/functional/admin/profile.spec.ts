import { test } from "@japa/runner";

import AdminAuditLog from "#models/admin_audit_log";
import User from "#models/user";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { makeUser } from "#tests/helpers/members";

const URL = "/api/v1/admin/profile";
const PASSWORD = "Passw0rd1!";

async function createAdmin(email = "admin@raayti.dev") {
    return makeUser({ email, passwordHash: PASSWORD, role: "owner", locale: "fa" });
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
        const shopper = await makeUser({ email: "shopper@raayti.dev", passwordHash: PASSWORD, role: "customer" });
        const res = await client.get(URL).withGuard("api").loginAs(shopper);
        res.assertStatus(403);
    });

    test("GET returns the signed-in admin's profile", async ({ client, assert }) => {
        const admin = await createAdmin();
        const res = await client.get(URL).withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.email, "admin@raayti.dev");
        assert.isNull(res.body().data.display_name);
        assert.notProperty(res.body().data, "password_hash");
    });

    test("PATCH updates the membership's display name and locale", async ({ client, assert }) => {
        const admin = await createAdmin();
        const res = await client.patch(URL).withGuard("api").loginAs(admin).json({ display_name: "Sara Admin", locale: "en" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.display_name, "Sara Admin");
        assert.equal(data.email, "admin@raayti.dev");
        assert.equal(data.locale, "en");
        const audit = await AdminAuditLog.query().where("action", "admin.profile.updated").first();
        assert.isNotNull(audit);
        const row = await User.findOrFail(admin.id);
        assert.isNull(row.email, "a membership row never stores an email");
    });

    test("PATCH clears the display name with null", async ({ client, assert }) => {
        const admin = await createAdmin();
        admin.merge({ displayName: "Old" });
        await admin.save();
        const res = await client.patch(URL).withGuard("api").loginAs(admin).json({ display_name: null });
        res.assertStatus(200);
        assert.isNull(res.body().data.display_name);
    });

    test("same-value PATCH is a no-op without an audit row", async ({ client, assert }) => {
        const admin = await createAdmin();
        const res = await client
            .patch(URL)
            .withGuard("api")
            .loginAs(admin)
            .json({ email: "ADMIN@raayti.dev", locale: "fa", display_name: "" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const audits = await AdminAuditLog.query().where("action", "admin.profile.updated");
        assert.lengthOf(audits, 0);
    });

    test("PATCH refuses an email or phone change: the account owns its contacts", async ({ client, assert }) => {
        const admin = await createAdmin();
        for (const body of [{ email: "new@raayti.dev" }, { phone: "09121234567" }]) {
            const res = await client.patch(URL).withGuard("api").loginAs(admin).json(body);
            res.assertStatus(422);
            assert.equal(res.body().errors[0].rule, "profile.account_managed");
        }
        const audits = await AdminAuditLog.query().where("action", "admin.profile.updated");
        assert.lengthOf(audits, 0);
    });

    test("PATCH accepts the admin form's full body: the echoed email and a null phone are unchanged", async ({
        client,
        assert,
    }) => {
        const admin = await createAdmin();
        const res = await client
            .patch(URL)
            .withGuard("api")
            .loginAs(admin)
            .json({ display_name: "Sara Admin", email: "admin@raayti.dev", phone: null });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.display_name, "Sara Admin");
        assert.isNull(res.body().data.phone);
    });

    test("PATCH saves the display name of a phone-only account", async ({ client, assert }) => {
        const admin = await makeUser({ email: null, phone: "09125550000", role: "owner", locale: "fa" });
        const res = await client.patch(URL).withGuard("api").loginAs(admin).json({ display_name: "Reza", phone: null });
        res.assertStatus(200);
        assert.equal(res.body().data.display_name, "Reza");
        assert.isNull(res.body().data.email);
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

    test("refuses a password change: the account owns the password", async ({ client, assert }) => {
        const admin = await createAdmin();
        await User.accessTokens.create(admin);
        const res = await client
            .post(`${URL}/password`)
            .withGuard("api")
            .loginAs(admin)
            .json({ current_password: PASSWORD, password: "N3wPassword!", password_confirmation: "N3wPassword!" });
        res.assertStatus(422);
        assert.equal(res.body().errors[0].rule, "profile.account_managed");
        assert.lengthOf(await User.accessTokens.all(admin), 2, "no session is revoked");
    });

    test("still validates the body before refusing", async ({ client }) => {
        const admin = await createAdmin();
        const res = await client
            .post(`${URL}/password`)
            .withGuard("api")
            .loginAs(admin)
            .json({ current_password: PASSWORD, password: "N3wPassword!", password_confirmation: "different" });
        res.assertStatus(422);
    });
});
