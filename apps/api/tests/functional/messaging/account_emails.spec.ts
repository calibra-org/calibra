import db from "@adonisjs/lucid/services/db";
import mail from "@adonisjs/mail/services/main";
import { test } from "@japa/runner";

import { UserFactory } from "#factories/user_factory";
import { NotificationMail } from "#mails/notification_mail";
import Customer from "#models/customer";
import { createMember } from "#tests/helpers/members";
import { deliveries, resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";

/** Pull the single-use token out of a rendered reset/invite email. */
function tokenFrom(sent: NotificationMail): { url: string; token: string } {
    const match = sent.html.match(/href="([^"]*reset-password\?token=([a-f0-9]{64})[^"]*)"/);
    if (!match) throw new Error("no reset link in email");
    return { url: match[1].replace(/&amp;/g, "&"), token: match[2] };
}

test.group("Messaging / password reset + invite emails", (group) => {
    group.each.setup(() => resetMessaging());
    group.each.teardown(() => mail.restore());
    group.teardown(() => restoreMessagingDefaults());

    test("shopper forgot-password emails a storefront link whose token resets the password", async ({ client, assert }) => {
        const { mails } = mail.fake();
        const user = await UserFactory.merge({ email: "reset-shopper@example.com" }).create();

        const forgot = await client.post("/api/v1/auth/password/forgot").json({ email: user.email });
        forgot.assertStatus(200);
        forgot.assertAgainstApiSpec();

        mails.assertSentCount(1);
        const sent = mails.sent()[0] as NotificationMail;
        assert.equal(sent.to, "reset-shopper@example.com");
        const { url, token } = tokenFrom(sent);
        assert.notInclude(url, ".admin.");
        assert.notInclude(url, "invite=1");

        const [row] = await deliveries({ type: "password_reset" });
        assert.equal(row.status, "sent");
        assert.isNull(row.secret_payload, "the reset link is not kept after sending");

        const reset = await client.post("/api/v1/auth/password/reset").json({ token, password: "NewPassw0rd" });
        reset.assertStatus(200);
    });

    test("a staff account's email gets no shopper reset mail", async ({ client, assert }) => {
        const { mails } = mail.fake();
        const staff = await createMember({ role: "owner", email: "reset-admin@example.com" });
        (await client.post("/api/v1/auth/password/forgot").json({ email: "reset-admin@example.com" })).assertStatus(200);
        mails.assertNoneSent();
        assert.lengthOf(
            await db.connection("postgres_admin").from("password_reset_tokens").where("user_id", Number(staff.id)),
            0,
        );
    });

    test("unknown emails still answer 200 and send nothing", async ({ client, assert }) => {
        const { mails } = mail.fake();
        (await client.post("/api/v1/auth/password/forgot").json({ email: "nobody@example.com" })).assertStatus(200);
        mails.assertNoneSent();
        assert.lengthOf(await deliveries(), 0);
    });

    test("admin send-password-reset emails the customer", async ({ client, assert }) => {
        const { mails } = mail.fake();
        const admin = await UserFactory.apply("owner").create();
        const user = await UserFactory.merge({ email: "linked@example.com" }).create();
        const customer = await Customer.create({
            userId: user.id,
            firstName: "L",
            lastName: "C",
            countryDefault: "IR",
            status: "active",
        } as never);

        const res = await client.post(`/api/v1/admin/customers/${customer.id}/send-password-reset`).loginAs(admin);
        res.assertStatus(200);
        mails.assertSentCount(1);
        assert.equal(
            res.body().data.reset_token,
            tokenFrom(mails.sent()[0] as NotificationMail).token,
            "echoed only outside production",
        );
    });

    test("convert-to-account sends an account invite", async ({ client, assert }) => {
        const { mails } = mail.fake();
        const admin = await UserFactory.apply("owner").create();
        const guest = await Customer.create({ firstName: "G", lastName: "G", countryDefault: "IR", status: "active" } as never);

        const res = await client
            .post(`/api/v1/admin/customers/${guest.id}/convert-to-account`)
            .loginAs(admin)
            .json({ email: "invited@example.com", send_password_reset_email: true });
        res.assertStatus(200);

        const sent = mails.sent()[0] as NotificationMail;
        assert.equal(sent.to, "invited@example.com");
        assert.include(tokenFrom(sent).url, "invite=1");
        const [row] = await deliveries({ type: "account_invite" });
        assert.equal(row.status, "sent");
    });

    test("staff create an account customer with a set-password invite, never with a password", async ({ client, assert }) => {
        const { mails } = mail.fake();
        const staff = await createMember({ role: "staff", email: "staff-creator@example.com" });

        const withPassword = await client
            .post("/api/v1/admin/customers")
            .loginAs(staff)
            .json({ first_name: "P", last_name: "W", email: "pw-customer@example.com", password: "Passw0rd1!" });
        withPassword.assertStatus(403);
        const emailOnly = await client
            .post("/api/v1/admin/customers")
            .loginAs(staff)
            .json({ first_name: "E", last_name: "O", email: "email-only@example.com" });
        emailOnly.assertStatus(422);
        const linkOnly = await client
            .post("/api/v1/admin/customers")
            .loginAs(staff)
            .json({ first_name: "L", last_name: "O", send_password_reset_email: true });
        linkOnly.assertStatus(422);
        mails.assertNoneSent();

        const res = await client
            .post("/api/v1/admin/customers")
            .loginAs(staff)
            .json({ first_name: "I", last_name: "C", email: "invited-new@example.com", send_password_reset_email: true });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.user.email, "invited-new@example.com");

        mails.assertSentCount(1);
        const sent = mails.sent()[0] as NotificationMail;
        assert.equal(sent.to, "invited-new@example.com");
        const { url, token } = tokenFrom(sent);
        assert.include(url, "invite=1");
        assert.equal(res.body().data.reset_token, token, "echoed only outside production");
        (await client.post("/api/v1/auth/password/reset").json({ token, password: "Chosen123" })).assertStatus(200);
    });

    test("staff convert a guest by invite link; choosing its password is refused", async ({ client, assert }) => {
        const { mails } = mail.fake();
        const staff = await createMember({ role: "staff", email: "staff-converter@example.com" });
        const guest = await Customer.create({ firstName: "G", lastName: "S", countryDefault: "IR", status: "active" } as never);

        const withPassword = await client
            .post(`/api/v1/admin/customers/${guest.id}/convert-to-account`)
            .loginAs(staff)
            .json({ email: "guest-staff@example.com", password: "Passw0rd1!" });
        withPassword.assertStatus(403);

        const res = await client
            .post(`/api/v1/admin/customers/${guest.id}/convert-to-account`)
            .loginAs(staff)
            .json({ email: "guest-staff@example.com", send_password_reset_email: true });
        res.assertStatus(200);
        mails.assertSentCount(1);
        assert.include(tokenFrom(mails.sent()[0] as NotificationMail).url, "invite=1");
    });
});
