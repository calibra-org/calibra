import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { SignupVerificationService } from "#services/platform/signup_verification_service";
import { createMember } from "#tests/helpers/members";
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

const ENDPOINT = "/api/v1/signup/enter";

function enter(client: ApiClient, token: string, shop: string) {
    return client.post(ENDPOINT).json({ verification_token: token, shop });
}

function create(client: ApiClient, token: string, slug: string, ref?: string) {
    return client
        .post("/api/v1/signup")
        .header("Idempotency-Key", idempotencyKey())
        .json({ verification_token: token, shop_name: "کافه لیلا", slug, accept_terms: true, ref });
}

async function tokenSpent(phone: string): Promise<boolean> {
    const row = await admin().from("signup_verifications").where("phone", phone).orderBy("id", "desc").firstOrFail();
    return row.token_consumed_at !== null;
}

/** `POST /api/v1/signup/enter`: a proved phone goes into a shop it already belongs to, with no second code. */
test.group("Signup / enter an existing shop", (group) => {
    let sms: FakeSignupSms;
    group.each.setup(async () => {
        await resetPlatformFixtures();
        await resetSignupTables();
        clearSignupEnv();
        setSignupEnv({ SIGNUP_MODE: "open" });
        const fake = installFakeSms();
        sms = fake.sms;
        return () => {
            fake.restore();
            clearSignupEnv();
        };
    });

    /** A shop the phone belongs to as `role`, made by the console. */
    async function shopOf(client: ApiClient, phone: string, role: "owner" | "staff" = "owner") {
        const slug = uid();
        const shop = await provisionShop(client, await operatorToken(client), slug, { send_invite: false });
        const member = await createMember({ phone, role, tenantId: shop.id });
        return { id: Number(shop.id), slug, member };
    }

    test("answers a one-time handoff that signs the person into the shop they chose", async ({ client, assert }) => {
        const phone = freshPhone();
        const first = await shopOf(client, phone);
        const second = await shopOf(client, phone, "staff");
        const token = await verifiedToken(client, sms, phone);

        const res = await enter(client, token, ` ${second.slug.toUpperCase()} `);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(Object.keys(res.body().data), ["handoff_url"]);
        const url = new URL(res.body().data.handoff_url);
        assert.equal(url.pathname, "/api/signup-handoff");

        const session = await client.post("/api/v1/staff/auth/handoff/exchange").json({ code: url.searchParams.get("code") });
        session.assertStatus(200);
        assert.equal(session.body().data.shop.slug, second.slug);
        assert.sameMembers(
            session.body().data.memberships.map((m: { shop: { slug: string } }) => m.shop.slug),
            [first.slug, second.slug],
        );
        assert.lengthOf(await admin().from("signups"), 0, "entering is not a signup");
    });

    test("success spends the token: neither a second entry nor a new shop", async ({ client, assert }) => {
        const phone = freshPhone();
        const shop = await shopOf(client, phone);
        const token = await verifiedToken(client, sms, phone);
        (await enter(client, token, shop.slug)).assertStatus(200);
        for (const res of [await enter(client, token, shop.slug), await create(client, token, signupSlug())]) {
            res.assertStatus(409);
            assert.equal(res.body().errors[0].code, "E_VERIFICATION_USED");
            assert.equal(res.body().errors[0].existing_shops[0].slug, shop.slug);
        }
    });

    test("two entries racing on one token mint one handoff", async ({ client, assert }) => {
        const phone = freshPhone();
        const shop = await shopOf(client, phone);
        const token = await verifiedToken(client, sms, phone);
        const answers = await Promise.all([enter(client, token, shop.slug), enter(client, token, shop.slug)]);
        assert.deepEqual(answers.map((res) => res.status()).sort(), [200, 409]);
        assert.lengthOf(await admin().from("signup_handoff_tokens").where("tenant_id", shop.id), 1);
    });

    test("somebody else's shop and an unknown one are the same refusal, and the token stays good", async ({ client, assert }) => {
        const phone = freshPhone();
        const mine = await shopOf(client, phone);
        const theirs = await shopOf(client, freshPhone());
        const token = await verifiedToken(client, sms, phone);
        const answers = [await enter(client, token, theirs.slug), await enter(client, token, "no-such-shop")];
        for (const res of answers) {
            res.assertStatus(403);
            res.assertAgainstApiSpec();
            assert.equal(res.body().errors[0].code, "E_SIGNUP_SHOP_UNAVAILABLE");
            assert.deepEqual(
                res.body().errors[0].existing_shops.map((s: { slug: string }) => s.slug),
                [mine.slug],
            );
        }
        assert.deepEqual(answers[0].body(), answers[1].body());
        assert.lengthOf(await admin().from("signup_handoff_tokens"), 0);
        assert.isFalse(await tokenSpent(phone));
        (await enter(client, token, mine.slug)).assertStatus(200);
    });

    test("a membership lost after the code was checked no longer opens the shop", async ({ client, assert }) => {
        const phone = freshPhone();
        const shop = await shopOf(client, phone);
        const token = await verifiedToken(client, sms, phone);
        const lost = [
            () => admin().from("users").where("id", Number(shop.member.id)).update({ deleted_at: new Date() }),
            () => admin().from("accounts").where("id", Number(shop.member.accountId)).update({ deactivated_at: new Date() }),
            () => admin().from("tenants").where("id", shop.id).update({ status: "archived" }),
            () => admin().from("accounts").where("id", Number(shop.member.accountId)).update({ phone_verified_at: null }),
        ];
        for (const lose of lost) {
            await lose();
            (await enter(client, token, shop.slug)).assertStatus(403);
            await admin().from("users").where("id", Number(shop.member.id)).update({ deleted_at: null });
            await admin()
                .from("accounts")
                .where("id", Number(shop.member.accountId))
                .update({ deactivated_at: null, phone_verified_at: new Date() });
            await admin().from("tenants").where("id", shop.id).update({ status: "active" });
        }
        assert.isFalse(await tokenSpent(phone));
    });

    test("an expired or unknown token is 410, and closed signup is 503", async ({ client, assert }) => {
        const phone = freshPhone();
        const shop = await shopOf(client, phone);
        const token = await verifiedToken(client, sms, phone);
        await admin()
            .from("signup_verifications")
            .where("phone", phone)
            .update({ token_expires_at: new Date(Date.now() - 1000) });
        for (const raw of [token, `svt_${"a".repeat(43)}`, "nonsense"]) {
            const res = await enter(client, raw, shop.slug);
            res.assertStatus(410);
            assert.equal(res.body().errors[0].code, "E_VERIFICATION_EXPIRED");
        }
        setSignupEnv({ SIGNUP_MODE: "closed" });
        (await enter(client, token, shop.slug)).assertStatus(503);
        assert.isNotNull(await SignupVerificationService.peekToken(token));
    });

    test("signup keeps every place on the site it can start from", async ({ client, assert }) => {
        const phone = freshPhone();
        const slug = signupSlug();
        (await create(client, await verifiedToken(client, sms, phone), slug, "notFound")).assertStatus(201);
        const row = await admin().from("signups").where("slug", slug).firstOrFail();
        assert.equal(row.ref, "notFound");
    });
});
