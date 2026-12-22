import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { AccountFactory } from "#factories/account_factory";
import Account from "#models/account";
import { impersonationAbilities } from "#services/auth/impersonation";
import { TrialService } from "#services/platform/trial_service";
import { TenantProvisioningService } from "#services/tenant_provisioning_service";
import { createMember } from "#tests/helpers/members";
import { admin, resetPlatformFixtures } from "#tests/helpers/platform";
import { clearSignupEnv, freshPhone, setSignupEnv, signupSlug } from "#tests/helpers/signup";
import { captureStaffMessages } from "#tests/helpers/staff";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const ENDPOINT = "/api/v1/staff/shops";

/** An account with a verified phone (and email, unless told otherwise) and an `act_` bearer for it. */
async function phoneAccount(overrides: Partial<{ phoneVerified: boolean; maxShops: number | null }> = {}) {
    const account = await AccountFactory.merge({
        phone: freshPhone(),
        phoneVerifiedAt: overrides.phoneVerified === false ? null : DateTime.utc(),
        maxShops: overrides.maxShops ?? null,
    }).create();
    const bearer = (await Account.accessTokens.create(account)).value!.release();
    return { account, bearer };
}

/** Shops the account created, straight through provisioning (the API's own budgets stay unspent). */
async function seedCreatedShops(accountId: number, count: number): Promise<number[]> {
    const ids: number[] = [];
    for (let i = 0; i < count; i += 1) {
        const result = await admin().transaction((trx) =>
            new TenantProvisioningService().provisionInTrx(trx, {
                slug: signupSlug(),
                name: "Seeded",
                planKey: "starter",
                currencyCode: "IRR",
                ownerAccountId: accountId,
                createdByAccountId: accountId,
            }),
        );
        ids.push(result.id);
    }
    return ids;
}

/** Marks a shop archived `daysAgo` days ago, as the lifecycle service would have. */
async function archiveDaysAgo(tenantId: number, daysAgo: number): Promise<void> {
    const at = DateTime.utc().minus({ days: daysAgo }).toJSDate();
    await admin().from("tenants").where("id", tenantId).update({ status: "archived", archived_at: at });
    await admin()
        .table("tenant_lifecycle_events")
        .insert({
            tenant_id: tenantId,
            kind: "archived",
            from_status: "active",
            to_status: "archived",
            metadata: JSON.stringify({}),
            occurred_at: at,
        });
}

function create(client: ApiClient, bearer: string, slug = signupSlug(), name = "فروشگاه تازه") {
    return client.post(ENDPOINT).bearerToken(bearer).json({ name, slug });
}

/**
 * Self-serve shop creation from the switcher (`docs/multi-workspace.md` §3.9, §5.1): a verified
 * phone, the per-account cap counting created shops (and ones closed within the cooldown) under the
 * account lock, a 14-day trial exactly like signup, the `switcher` provenance stamp trial expiry
 * picks up, and review mode.
 */
test.group("shops / create from the switcher", (group) => {
    let capture: ReturnType<typeof captureStaffMessages>;
    /** The shops the last case created would otherwise outlive the group and leak into later specs. */
    group.teardown(async () => {
        await resetPlatformFixtures();
    });
    group.each.setup(async () => {
        await resetPlatformFixtures();
        setSignupEnv({ SIGNUP_MODE: "open", SIGNUP_TRIAL_DAYS: 14 });
        capture = captureStaffMessages();
        return () => {
            capture.restore();
            clearSignupEnv();
        };
    });

    test("fills the shop with samples of its kind when asked", async ({ client, assert }) => {
        const { bearer } = await phoneAccount();
        const res = await client
            .post(ENDPOINT)
            .bearerToken(bearer)
            .json({ name: "فروشگاه تازه", slug: signupSlug(), shop_kind: "jewellery", with_samples: true });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.samples, "ready");
        assert.lengthOf(await admin().from("products").where("tenant_id", res.body().data.shop.id), 8);
        const plain = await create(client, bearer);
        plain.assertStatus(201);
        assert.equal(plain.body().data.samples, "none");
        assert.lengthOf(await admin().from("products").where("tenant_id", plain.body().data.shop.id), 0);
    });

    test("401 without a token; 403 without a verified phone", async ({ client, assert }) => {
        (await client.post(ENDPOINT).json({ name: "x", slug: signupSlug() })).assertStatus(401);
        const { bearer } = await phoneAccount({ phoneVerified: false });
        const res = await create(client, bearer);
        res.assertStatus(403);
        assert.equal(res.body().errors[0].code, "E_PHONE_VERIFICATION_REQUIRED");
    });

    test("a new shop: owner membership, creator stamp, 14-day trial, switcher provenance, mail", async ({ client, assert }) => {
        const { account, bearer } = await phoneAccount();
        const slug = signupSlug();
        const res = await create(client, bearer, slug);
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.shop.slug, slug);
        assert.equal(data.shop.status, "active");
        assert.deepEqual(data.shops, { used: 1, max: 5 });

        const tenant = await admin().from("tenants").where("slug", slug).firstOrFail();
        assert.equal(Number(tenant.created_by_account_id), Number(account.id));
        assert.equal(tenant.attributes.signup.source, "switcher");
        assert.equal(Number(tenant.attributes.signup.account_id), Number(account.id));
        assert.isFalse(tenant.maintenance_mode);
        const owner = await admin().from("users").where("tenant_id", tenant.id).where("role", "owner").firstOrFail();
        assert.equal(Number(owner.account_id), Number(account.id));
        assert.equal(Number(owner.id), data.membership_id);
        const subscription = await admin().from("subscriptions").where("tenant_id", tenant.id).firstOrFail();
        assert.equal(subscription.status, "trialing");
        const trialEnd = DateTime.fromJSDate(subscription.trial_ends_at).toISODate();
        assert.equal(data.trial_ends_at, trialEnd);
        assert.oneOf(trialEnd, [
            DateTime.utc().plus({ days: 14 }).toISODate(),
            DateTime.now().setZone("Asia/Tehran").plus({ days: 14 }).toISODate(),
        ]);

        await new Promise((resolve) => setTimeout(resolve, 25));
        assert.isTrue(capture.messages.some((m) => m.kind === "shop_created" && m.to === account.email));

        const summary = await new TrialService().run(data.trial_ends_at);
        assert.isAtLeast(summary.scanned, 1, "trial expiry scans the switcher shop");
    });

    test("the slug policy answers like signup", async ({ client, assert }) => {
        const { bearer } = await phoneAccount();
        const taken = signupSlug();
        (await create(client, bearer, taken)).assertStatus(201);
        const again = await create(client, bearer, taken);
        again.assertStatus(409);
        assert.equal(again.body().errors[0].code, "E_SLUG_TAKEN");
        const digits = await create(client, bearer, "123456");
        digits.assertStatus(422);
    });

    test("the cap: 422 at five created shops; the account override raises it", async ({ client, assert }) => {
        const { account, bearer } = await phoneAccount();
        await seedCreatedShops(Number(account.id), 5);
        const res = await create(client, bearer);
        res.assertStatus(422);
        assert.equal(res.body().errors[0].code, "E_SHOP_LIMIT_REACHED");
        assert.equal(res.body().errors[0].used, 5);
        assert.equal(res.body().errors[0].max, 5);

        await admin().from("accounts").where("id", String(account.id)).update({ max_shops: 6 });
        const raised = await create(client, bearer);
        raised.assertStatus(201);
        assert.deepEqual(raised.body().data.shops, { used: 6, max: 6 });
    });

    test("a shop closed 10 days ago still counts; one closed 40 days ago does not", async ({ client, assert }) => {
        setSignupEnv({ ACCOUNT_MAX_SHOPS: 1 });
        const { account, bearer } = await phoneAccount();
        const [shop] = await seedCreatedShops(Number(account.id), 1);
        await archiveDaysAgo(shop!, 10);
        const refused = await create(client, bearer);
        refused.assertStatus(422);
        assert.equal(refused.body().errors[0].code, "E_SHOP_LIMIT_REACHED");

        await admin().from("tenant_lifecycle_events").where("tenant_id", shop!).delete();
        await archiveDaysAgo(shop!, 40);
        (await create(client, bearer)).assertStatus(201);
    });

    test("ownership of another shop does not use the quota", async ({ client, assert }) => {
        setSignupEnv({ ACCOUNT_MAX_SHOPS: 1 });
        const owner = await createMember({ phone: freshPhone(), role: "owner" });
        const account = await Account.findOrFail(owner.accountId);
        const bearer = (await Account.accessTokens.create(account)).value!.release();
        const res = await create(client, bearer);
        res.assertStatus(201);
        assert.deepEqual(res.body().data.shops, { used: 1, max: 1 });
    });

    test("two concurrent creates at cap minus one: exactly one shop is made", async ({ client, assert }) => {
        setSignupEnv({ ACCOUNT_MAX_SHOPS: 2 });
        const { account, bearer } = await phoneAccount();
        await seedCreatedShops(Number(account.id), 1);
        const results = await Promise.all([create(client, bearer), create(client, bearer)]);
        const statuses = results.map((r) => r.status()).sort();
        assert.deepEqual(statuses, [201, 422]);
        const made = await admin().from("tenants").where("created_by_account_id", String(account.id)).count("* as n").first();
        assert.equal(Number(made?.n), 2);
    });

    test("review mode (and a closed public form) holds the new shop for review", async ({ client, assert }) => {
        for (const mode of ["review", "closed"] as const) {
            setSignupEnv({ SIGNUP_MODE: mode });
            const { bearer } = await phoneAccount();
            const slug = signupSlug();
            const res = await create(client, bearer, slug);
            res.assertStatus(201);
            assert.equal(res.body().data.shop.status, "pending_review");
            const tenant = await admin().from("tenants").where("slug", slug).firstOrFail();
            assert.isTrue(tenant.maintenance_mode);
            assert.equal(tenant.attributes.pause.reason, "signup_review");
            assert.equal(tenant.attributes.signup.mode, "review");
        }
    });

    test("a console impersonation token cannot create shops", async ({ client, assert }) => {
        const { account } = await phoneAccount();
        const bearer = (await Account.accessTokens.create(account, impersonationAbilities(1, TEST_TENANT_ID))).value!.release();
        const res = await create(client, bearer);
        res.assertStatus(403);
        assert.equal(res.body().errors[0].code, "E_IMPERSONATION_SCOPE");
    });
});
