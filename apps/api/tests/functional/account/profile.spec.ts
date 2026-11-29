import mail from "@adonisjs/mail/services/main";
import { test } from "@japa/runner";

import CustomerIranProfile from "#models/customer_iran_profile";
import CustomerMarketingConsentHistory from "#models/customer_marketing_consent_history";
import EmailVerificationToken from "#models/email_verification_token";
import User from "#models/user";
import { createShopper, resetAccountArea } from "#tests/helpers/account";
import { deliveries, resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";

/** A valid national ID (check digit 9) and the same number with a broken check digit. */
const VALID_NID = "0499370899";
const BAD_NID = "0499370898";

test.group("Account / profile", (group) => {
    group.each.setup(async () => {
        await resetAccountArea();
        await resetMessaging();
    });
    group.each.teardown(() => mail.restore());
    group.teardown(() => restoreMessagingDefaults());

    test("anonymous → 401", async ({ client }) => {
        const response = await client.get("/api/v1/account/profile");
        response.assertStatus(401);
    });

    test("shows the personal info card with the phone as the identity", async ({ client, assert }) => {
        const { user, phone } = await createShopper();
        const response = await client.get("/api/v1/account/profile").loginAs(user);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.equal(data.phone, phone);
        assert.isNull(data.email);
        assert.isFalse(data.email_verified);
        assert.isFalse(data.newsletter);
    });

    test("updates name, national ID (Persian digits accepted), birth date and gender one field at a time", async ({
        client,
        assert,
    }) => {
        const { user, customer } = await createShopper();
        const persianNid = "۰۴۹۹۳۷۰۸۹۹";
        const response = await client
            .patch("/api/v1/account/profile")
            .loginAs(user)
            .json({ first_name: "Mina", national_id: persianNid, birth_date: "1995-03-21", gender: "female" });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.equal(data.first_name, "Mina");
        assert.equal(data.last_name, "Karimi");
        assert.equal(data.national_id, VALID_NID);
        assert.equal(data.birth_date, "1995-03-21");
        assert.equal(data.gender, "female");

        const iran = await CustomerIranProfile.findByOrFail("customer_id", customer.id);
        assert.equal(iran.nationalId, VALID_NID);

        const cleared = await client.patch("/api/v1/account/profile").loginAs(user).json({ national_id: null, gender: null });
        cleared.assertStatus(200);
        assert.isNull(cleared.body().data.national_id);
        assert.isNull(cleared.body().data.gender);
        assert.equal(cleared.body().data.birth_date, "1995-03-21");
    });

    test("national ID only touches its own column — fiscal fields on the same row survive", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        await CustomerIranProfile.create({ customerId: Number(customer.id), economicCode: "123456789012" });
        const response = await client.patch("/api/v1/account/profile").loginAs(user).json({ national_id: VALID_NID });
        response.assertStatus(200);
        const iran = await CustomerIranProfile.findByOrFail("customer_id", customer.id);
        assert.equal(iran.economicCode, "123456789012");
        assert.equal(iran.nationalId, VALID_NID);
    });

    test("a national ID with a bad checksum is a localized 422 (fa and en)", async ({ client, assert }) => {
        const { user } = await createShopper();
        const fa = await client
            .patch("/api/v1/account/profile")
            .loginAs(user)
            .header("Accept-Language", "fa")
            .json({ national_id: BAD_NID });
        fa.assertStatus(422);
        assert.equal(fa.body().errors[0].field, "national_id");
        assert.equal(fa.body().errors[0].message, "کد ملی واردشده معتبر نیست.");

        const en = await client
            .patch("/api/v1/account/profile")
            .loginAs(user)
            .header("Accept-Language", "en")
            .json({ national_id: BAD_NID });
        en.assertStatus(422);
        assert.equal(en.body().errors[0].message, "The national ID is not valid.");

        const sameDigits = await client.patch("/api/v1/account/profile").loginAs(user).json({ national_id: "1111111111" });
        sameDigits.assertStatus(422);
    });

    test("a future or malformed birth date is refused", async ({ client }) => {
        const { user } = await createShopper();
        const future = await client.patch("/api/v1/account/profile").loginAs(user).json({ birth_date: "2999-01-01" });
        future.assertStatus(422);
        const malformed = await client.patch("/api/v1/account/profile").loginAs(user).json({ birth_date: "1995-02-30" });
        malformed.assertStatus(422);
    });

    test("newsletter opt-in writes one consent row; the same value again is a no-op", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const on = await client.patch("/api/v1/account/profile").loginAs(user).json({ newsletter: true });
        on.assertStatus(200);
        assert.isTrue(on.body().data.newsletter);
        await client.patch("/api/v1/account/profile").loginAs(user).json({ newsletter: true });
        const rows = await CustomerMarketingConsentHistory.query().where("customer_id", Number(customer.id));
        assert.lengthOf(rows, 1);
        assert.equal(rows[0].channel, "email");
        assert.equal(rows[0].source, "account");
    });

    test("email change: link mailed through the engine, address verified only once the token is used", async ({
        client,
        assert,
    }) => {
        mail.fake();
        const { user } = await createShopper();
        const request = await client.post("/api/v1/account/profile/email").loginAs(user).json({ email: "Mina@Example.com" });
        request.assertStatus(202);
        request.assertAgainstApiSpec();
        assert.equal(request.body().data.pending_email, "mina@example.com");
        assert.isNull(request.body().data.email);
        const token = request.body().dev_token as string;
        assert.match(token, /^[a-f0-9]{64}$/);

        const [delivery] = await deliveries({ type: "email_verification" });
        assert.equal(delivery.channel, "email");
        assert.equal(delivery.recipient, "mina@example.com");

        const stored = await EmailVerificationToken.query().where("user_id", Number(user.id)).firstOrFail();
        assert.notEqual(stored.tokenHash, token);

        const verify = await client.post("/api/v1/account/email/verify").json({ token });
        verify.assertStatus(200);
        verify.assertAgainstApiSpec();
        assert.equal(verify.body().data.email, "mina@example.com");

        const fresh = await User.findOrFail(user.id);
        assert.equal(fresh.email, "mina@example.com");
        assert.isNotNull(fresh.emailVerifiedAt);

        const again = await client.post("/api/v1/account/email/verify").json({ token });
        again.assertStatus(422);
        assert.equal(again.body().errors[0].code, "E_EMAIL_TOKEN_INVALID");

        const profile = await client.get("/api/v1/account/profile").loginAs(user);
        assert.isTrue(profile.body().data.email_verified);
        assert.isNull(profile.body().data.pending_email);
    });

    test("an email used by another account is refused; a second request inside a minute is throttled", async ({
        client,
        assert,
    }) => {
        mail.fake();
        await createShopper({ email: "taken@example.com" });
        const { user } = await createShopper();
        const taken = await client.post("/api/v1/account/profile/email").loginAs(user).json({ email: "taken@example.com" });
        taken.assertStatus(409);
        assert.equal(taken.body().errors[0].code, "E_EMAIL_TAKEN");

        const first = await client.post("/api/v1/account/profile/email").loginAs(user).json({ email: "new@example.com" });
        first.assertStatus(202);
        const second = await client.post("/api/v1/account/profile/email").loginAs(user).json({ email: "new2@example.com" });
        second.assertStatus(429);
        assert.equal(second.body().errors[0].code, "E_EMAIL_VERIFY_THROTTLED");
    });

    test("an unknown verification token is a 422; a malformed one fails validation", async ({ client, assert }) => {
        const unknown = await client.post("/api/v1/account/email/verify").json({ token: "a".repeat(64) });
        unknown.assertStatus(422);
        assert.equal(unknown.body().errors[0].code, "E_EMAIL_TOKEN_INVALID");
        const malformed = await client.post("/api/v1/account/email/verify").json({ token: "nope" });
        malformed.assertStatus(422);
    });
});
