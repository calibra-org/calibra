import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";
import {
    clearSignupEnv,
    type FakeSignupSms,
    freshPhone,
    idempotencyKey,
    installFakeSms,
    resetSignupTables,
    setSignupEnv,
    signupSlug,
    verifiedToken,
} from "#tests/helpers/signup";

/**
 * The console's view of self-serve signup (PLAN 8.7, design 05 §5): the fleet chip and source filter,
 * the review queue tab and its approval through the lifecycle endpoint, the shop's signup card, the
 * overview funnel, and the read-only settings.
 */
function platform(client: ApiClient, pat: string, method: "get" | "post", path: string) {
    return client[method](`/api/v1/platform/${path}`).header("Authorization", `Bearer ${pat}`);
}

async function signUp(client: ApiClient, sms: FakeSignupSms, phone = freshPhone()) {
    const token = await verifiedToken(client, sms, phone);
    const res = await client
        .post("/api/v1/signup")
        .header("Idempotency-Key", idempotencyKey())
        .json({ verification_token: token, shop_name: "گل‌فروشی بهار", slug: signupSlug(), accept_terms: true, ref: "hero" });
    res.assertStatus(201);
    return { tenantId: Number(res.body().data.tenant.id), slug: String(res.body().data.tenant.slug), phone };
}

test.group("Platform signups console", (group) => {
    let sms: FakeSignupSms;
    group.each.setup(async () => {
        await resetPlatformFixtures();
        await resetSignupTables();
        clearSignupEnv();
        const fake = installFakeSms();
        sms = fake.sms;
        return () => {
            fake.restore();
            clearSignupEnv();
        };
    });
    group.teardown(async () => {
        await resetSignupTables();
        await resetPlatformFixtures();
    });

    test("settings show signup closed by default and the mode an operator set", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const closed = await platform(client, pat, "get", "signup/settings");
        closed.assertStatus(200);
        closed.assertAgainstApiSpec();
        assert.equal(closed.body().data.mode, "closed");
        assert.equal(closed.body().data.test_phones, 0);

        setSignupEnv({ SIGNUP_MODE: "review" });
        assert.equal((await platform(client, pat, "get", "signup/settings")).body().data.mode, "review");
        (await client.get("/api/v1/platform/signup/settings")).assertStatus(401);
    });

    test("a review-mode signup shows with its chip, under the source filter and in the review tab", async ({
        client,
        assert,
    }) => {
        setSignupEnv({ SIGNUP_MODE: "review" });
        const pat = await operatorToken(client);
        const self = await signUp(client, sms);
        const consoleShop = await provisionShop(client, pat, uid(), { send_invite: false });

        const all = await platform(client, pat, "get", "tenants?tab=all&limit=100");
        all.assertStatus(200);
        all.assertAgainstApiSpec();
        const row = all.body().data.find((item: { id: number }) => item.id === self.tenantId);
        assert.equal(row.signup.source, "self_serve");
        assert.equal(row.signup.mode, "review");
        assert.equal(row.pause_reason, "signup_review");
        const consoleRow = all.body().data.find((item: { id: number }) => item.id === consoleShop.id);
        assert.isNull(consoleRow.signup);
        assert.isNull(consoleRow.pause_reason);

        const selfOnly = (await platform(client, pat, "get", "tenants?tab=all&source=self_serve")).body();
        assert.deepEqual(
            selfOnly.data.map((item: { id: number }) => item.id),
            [self.tenantId],
        );
        const consoleOnly = (await platform(client, pat, "get", "tenants?tab=all&source=console&limit=100")).body();
        assert.notInclude(
            consoleOnly.data.map((item: { id: number }) => item.id),
            self.tenantId,
        );

        const review = await platform(client, pat, "get", "tenants?tab=review");
        review.assertStatus(200);
        review.assertAgainstApiSpec();
        assert.deepEqual(
            review.body().data.map((item: { id: number }) => item.id),
            [self.tenantId],
        );
        assert.equal(review.body().meta.tab_counts.review, 1);

        const approve = await platform(client, pat, "post", `tenants/${self.tenantId}/maintenance`).json({ enabled: false });
        approve.assertStatus(200);
        approve.assertAgainstApiSpec();
        assert.isNull(approve.body().data.pause_reason);
        const after = (await platform(client, pat, "get", "tenants?tab=review")).body();
        assert.lengthOf(after.data, 0);
        assert.equal(after.meta.tab_counts.review, 0);
        const tenant = await admin().from("tenants").where("id", self.tenantId).firstOrFail();
        assert.notProperty(tenant.attributes, "pause");
        (await client.get("/api/v1/storefront/tenant").header("X-Raayti-Tenant", self.slug)).assertStatus(200);
    });

    test("the shop's signup card, and 404 for a console shop", async ({ client, assert }) => {
        setSignupEnv({ SIGNUP_MODE: "open" });
        const pat = await operatorToken(client);
        const self = await signUp(client, sms);
        const second = await signUp(client, sms);

        const card = await platform(client, pat, "get", `tenants/${self.tenantId}/signup`);
        card.assertStatus(200);
        card.assertAgainstApiSpec();
        const data = card.body().data;
        assert.equal(data.mode, "open");
        assert.equal(data.ref, "hero");
        assert.equal(data.phone, self.phone);
        assert.notEqual(data.phone_masked, self.phone);
        assert.equal(data.subscription_status, "trialing");
        assert.isString(data.trial_ends_at);
        assert.equal(data.products, 0);
        assert.isNull(data.pause_reason);
        assert.equal(data.network_shops_24h, 1, "the other signup came from the same address");
        assert.isAbove(second.tenantId, 0);

        const detail = (await platform(client, pat, "get", `tenants/${self.tenantId}`)).body().data;
        assert.equal(detail.signup.source, "self_serve");

        const consoleShop = await provisionShop(client, pat, uid(), { send_invite: false });
        const missing = await platform(client, pat, "get", `tenants/${consoleShop.id}/signup`);
        missing.assertStatus(404);
        assert.equal(missing.body().errors[0].code, "E_NOT_SELF_SERVE");
    });

    test("the overview funnel counts codes, verifications, shops, first sign-ins and first products", async ({
        client,
        assert,
    }) => {
        setSignupEnv({ SIGNUP_MODE: "review" });
        const pat = await operatorToken(client);
        const self = await signUp(client, sms);
        (await client.post("/api/v1/signup/otp").json({ phone: freshPhone() })).assertStatus(200);
        await admin().from("tenants").where("id", self.tenantId).update({ last_admin_activity_at: new Date() });

        const overview = await platform(client, pat, "get", "overview");
        overview.assertStatus(200);
        overview.assertAgainstApiSpec();
        const signup = overview.body().data.signup;
        assert.equal(signup.mode, "review");
        assert.equal(signup.new_24h, 1);
        assert.equal(signup.new_7d, 1);
        assert.equal(signup.awaiting_review, 1);
        assert.deepEqual(signup.funnel, {
            window_days: 30,
            otp_sent: 2,
            verified: 1,
            created: 1,
            first_login: 1,
            first_product: 0,
        });
    });
});
