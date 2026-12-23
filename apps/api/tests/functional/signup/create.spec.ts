import drive from "@adonisjs/drive/services/main";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";
import { createHash } from "node:crypto";

import { PlanArchived } from "#exceptions/provisioning_errors";
import { AccountFactory } from "#factories/account_factory";
import { KIND_ACCENTS } from "#services/samples/sample_kinds";
import { TenantProvisioningService } from "#services/tenant_provisioning_service";
import { signupBuckets } from "#start/limiter";
import { admin, resetPlatformFixtures } from "#tests/helpers/platform";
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
 * E5 `POST /api/v1/signup` (PLAN P8.3/P8.4, design 05 §3.3, §6, §8 Phase 1): the provisioned
 * self-serve shop (trialing, today + 14, no invoice, normalised owner phone from the token,
 * `attributes.signup`, audit row, handoff), idempotent replay with a fresh handoff, spent / expired
 * tokens, the slug race, the per-account cap and account resolution, typed provisioning failures, a forced failure that rolls
 * everything back and leaves the token reusable, review mode, and the closed gate.
 */
const ENDPOINT = "/api/v1/signup";

interface CreateOptions {
    token: string;
    slug?: string;
    key?: string;
    extra?: Record<string, unknown>;
}

function create(client: ApiClient, options: CreateOptions) {
    return client
        .post(ENDPOINT)
        .header("Idempotency-Key", options.key ?? idempotencyKey())
        .header("X-Client-User-Agent", "signup-spec/1.0")
        .json({
            verification_token: options.token,
            shop_name: "گل‌فروشی بهار",
            slug: options.slug ?? signupSlug(),
            accept_terms: true,
            terms_version: "1405-09",
            ref: "hero",
            ...options.extra,
        });
}

function sha256(value: string): string {
    return createHash("sha256").update(value, "utf8").digest("hex");
}

function handoffCode(url: string): string {
    return new URL(url).searchParams.get("code") ?? "";
}

test.group("Signup / create a shop", (group) => {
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

    test("fills the shop with samples of its kind when asked, and a replay answers the same", async ({ client, assert }) => {
        const token = await verifiedToken(client, sms, freshPhone());
        const key = idempotencyKey();
        const slug = signupSlug();
        const extra = { shop_kind: "beauty", with_samples: true };
        const res = await create(client, { token, slug, key, extra });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.samples, "ready");
        const tenantId = res.body().data.tenant.id as number;
        const count = async () => (await admin().from("products").where("tenant_id", tenantId)).length;
        assert.equal(await count(), 8);
        const { attributes } = await admin().from("tenants").where("id", tenantId).firstOrFail();
        assert.equal(attributes.signup.shop_kind, "beauty");
        assert.deepInclude(attributes.samples, { kind: "beauty", state: "ready" });
        const settings = await admin().from("settings").where("tenant_id", tenantId).where("group_key", "branding");
        assert.include(JSON.stringify(settings), KIND_ACCENTS.beauty, "it opens in its kind's colour");

        const replay = await create(client, { token, slug, key, extra });
        replay.assertStatus(201);
        assert.isTrue(replay.body().data.replayed);
        assert.equal(replay.body().data.samples, "ready");
        assert.equal(await count(), 8);
    });

    test("a replay finishes samples the first request could not", async ({ client, assert }) => {
        const token = await verifiedToken(client, sms, freshPhone());
        const key = idempotencyKey();
        const slug = signupSlug();
        const res = await create(client, { token, slug, key, extra: { shop_kind: "food" } });
        assert.equal(res.body().data.samples, "none");
        const tenantId = res.body().data.tenant.id as number;
        const row = await admin().from("tenants").where("id", tenantId).firstOrFail();
        assert.equal(row.attributes.signup.shop_kind, "food", "the kind is kept without samples");
        const samples = { kind: "food", version: 1, state: "pending", at: new Date().toISOString() };
        await admin()
            .from("tenants")
            .where("id", tenantId)
            .update({ attributes: JSON.stringify({ ...row.attributes, samples }) });
        const replay = await create(client, { token, slug, key, extra: { shop_kind: "food" } });
        assert.equal(replay.body().data.samples, "ready");
        assert.lengthOf(await admin().from("products").where("tenant_id", tenantId), 8);
    });

    test("a broken photo store never fails the signup", async ({ client, assert, cleanup }) => {
        const disk = drive.use("media") as unknown as { put: (...args: unknown[]) => Promise<void> };
        const put = disk.put;
        disk.put = async () => {
            throw new Error("bucket down");
        };
        cleanup(() => {
            disk.put = put;
        });
        const token = await verifiedToken(client, sms, freshPhone());
        const res = await create(client, { token, extra: { shop_kind: "home", with_samples: true } });
        res.assertStatus(201);
        assert.equal(res.body().data.samples, "pending");
    });

    test("an unknown kind of shop is refused", async ({ client }) => {
        const token = await verifiedToken(client, sms, freshPhone());
        (await create(client, { token, extra: { shop_kind: "weapons", with_samples: true } })).assertStatus(422);
    });

    test("provisions a trialing shop for the verified phone with a one-time handoff", async ({ client, assert }) => {
        const phone = freshPhone();
        const token = await verifiedToken(client, sms, phone);
        const slug = signupSlug();
        const key = idempotencyKey();
        const res = await create(client, { token, slug, key, extra: { phone: "09350000000", email: "Owner@Example.com" } });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.tenant.slug, slug);
        assert.equal(data.tenant.name, "گل‌فروشی بهار");
        assert.equal(data.status, "active");
        assert.isFalse(data.replayed);
        assert.match(
            data.handoff_url,
            /** The single admin host's handoff route (`ADMIN_ORIGIN` in `.env.test`), never a per-shop host. */
            /^https:\/\/admin\.raayti\.test\/api\/signup-handoff\?code=sgh_[A-Za-z0-9_-]{43}$/,
        );
        const handoffTtl = new Date(data.handoff_expires_at).getTime() - Date.now();
        assert.isAbove(handoffTtl, 100_000);
        assert.isAtMost(handoffTtl, 120_000);

        const tenant = await admin().from("tenants").where("id", data.tenant.id).firstOrFail();
        assert.equal(tenant.status, "active");
        assert.isFalse(tenant.maintenance_mode);
        assert.equal(tenant.attributes.signup.source, "self_serve");
        assert.equal(tenant.attributes.signup.ref, "hero");
        assert.equal(tenant.attributes.signup.terms_version, "1405-09");
        assert.match(tenant.attributes.signup.ip_hash, /^[0-9a-f]{64}$/);
        assert.notProperty(tenant.attributes, "pause");

        const domain = await admin().from("tenant_domains").where("tenant_id", data.tenant.id).firstOrFail();
        assert.equal(domain.domain, `${slug}.raayti.com`);

        const subscription = await admin().from("subscriptions").where("tenant_id", data.tenant.id).firstOrFail();
        assert.equal(subscription.status, "trialing");
        const trialEnd = DateTime.fromJSDate(subscription.trial_ends_at).toISODate();
        assert.equal(data.trial_ends_at, trialEnd);
        assert.oneOf(trialEnd, [
            DateTime.utc().plus({ days: 14 }).toISODate(),
            DateTime.now().setZone("Asia/Tehran").plus({ days: 14 }).toISODate(),
        ]);
        assert.lengthOf(await admin().from("invoices").where("tenant_id", data.tenant.id), 0, "no day-one invoice");

        const owner = await admin().from("users").where("tenant_id", data.tenant.id).firstOrFail();
        assert.equal(owner.role, "owner");
        assert.isNull(owner.email, "a membership carries no contact");
        assert.isNull(owner.phone);
        assert.isNull(owner.password_hash);
        const account = await admin().from("accounts").where("id", owner.account_id).firstOrFail();
        assert.equal(account.phone, phone, "the account phone comes from the verification, never the body");
        assert.isNotNull(account.phone_verified_at);
        assert.equal(account.email, "owner@example.com");
        assert.isNull(account.email_verified_at, "a typed email is never verified by signup");
        assert.equal(Number(tenant.created_by_account_id), Number(account.id));

        const ledger = await admin().from("signups").where("idempotency_key", key).firstOrFail();
        assert.equal(ledger.status, "completed");
        assert.equal(Number(ledger.tenant_id), data.tenant.id);
        assert.equal(ledger.phone, phone);
        assert.equal(ledger.ref, "hero");
        assert.match(ledger.ua_hash, /^[0-9a-f]{64}$/);

        const verification = await admin().from("signup_verifications").where("phone", phone).firstOrFail();
        assert.isNotNull(verification.token_consumed_at);

        const handoffs = await admin().from("signup_handoff_tokens").where("tenant_id", data.tenant.id);
        assert.lengthOf(handoffs, 1);
        assert.equal(handoffs[0].token_hash, sha256(handoffCode(data.handoff_url)));
        assert.equal(Number(handoffs[0].user_id), Number(owner.id));
        assert.isNull(handoffs[0].consumed_at);

        const audit = await admin().from("platform_audit_log").where("action", "tenant.signup").firstOrFail();
        assert.equal(Number(audit.entity_id), data.tenant.id);
        assert.isNull(audit.actor_platform_user_id);
        assert.isNull(audit.ip_address);
    });

    test("the same Idempotency-Key replays the same shop with a fresh handoff", async ({ client, assert }) => {
        const token = await verifiedToken(client, sms, freshPhone());
        const key = idempotencyKey();
        const slug = signupSlug();
        const first = await create(client, { token, slug, key });
        first.assertStatus(201);
        const second = await create(client, { token, slug, key });
        second.assertStatus(201);
        second.assertAgainstApiSpec();
        assert.isTrue(second.body().data.replayed);
        assert.equal(second.body().data.tenant.id, first.body().data.tenant.id);
        assert.notEqual(handoffCode(second.body().data.handoff_url), handoffCode(first.body().data.handoff_url));
        assert.lengthOf(await admin().from("tenants").where("slug", slug), 1);
        assert.lengthOf(await admin().from("signup_handoff_tokens").where("tenant_id", first.body().data.tenant.id), 2);
    });

    test("a replay after the token's TTL is 410 E_VERIFICATION_EXPIRED and mints no handoff", async ({ client, assert }) => {
        const phone = freshPhone();
        const token = await verifiedToken(client, sms, phone);
        const key = idempotencyKey();
        const first = await create(client, { token, key });
        first.assertStatus(201);
        await admin()
            .from("signup_verifications")
            .where("phone", phone)
            .update({ token_expires_at: new Date(Date.now() - 1000) });
        const late = await create(client, { token, key });
        late.assertStatus(410);
        assert.equal(late.body().errors[0].code, "E_VERIFICATION_EXPIRED");
        assert.lengthOf(await admin().from("signup_handoff_tokens").where("tenant_id", first.body().data.tenant.id), 1);
    });

    test("a double submit creates one shop", async ({ client, assert }) => {
        const token = await verifiedToken(client, sms, freshPhone());
        const key = idempotencyKey();
        const slug = signupSlug();
        const results = await Promise.all([create(client, { token, slug, key }), create(client, { token, slug, key })]);
        const statuses = results.map((res) => res.status()).sort();
        assert.include(statuses, 201);
        for (const res of results) {
            if (res.status() !== 201) assert.equal(res.body().errors[0].code, "E_SIGNUP_IN_PROGRESS");
        }
        assert.lengthOf(await admin().from("tenants").where("slug", slug), 1);
    });

    test("a spent token under another key is 409 E_VERIFICATION_USED with the shop to sign in to", async ({ client, assert }) => {
        const token = await verifiedToken(client, sms, freshPhone());
        const slug = signupSlug();
        (await create(client, { token, slug })).assertStatus(201);
        const res = await create(client, { token });
        res.assertStatus(409);
        assert.equal(res.body().errors[0].code, "E_VERIFICATION_USED");
        assert.equal(res.body().errors[0].existing_shops[0].slug, slug);
    });

    test("an expired or unknown token is 410 E_VERIFICATION_EXPIRED", async ({ client, assert }) => {
        const phone = freshPhone();
        const token = await verifiedToken(client, sms, phone);
        await admin()
            .from("signup_verifications")
            .where("phone", phone)
            .update({ token_expires_at: new Date(Date.now() - 1000) });
        const expired = await create(client, { token });
        expired.assertStatus(410);
        assert.equal(expired.body().errors[0].code, "E_VERIFICATION_EXPIRED");

        const unknown = await create(client, { token: `svt_${"a".repeat(43)}` });
        unknown.assertStatus(410);
        assert.equal(unknown.body().errors[0].code, "E_VERIFICATION_EXPIRED");
        assert.lengthOf(await admin().from("tenants").whereILike("slug", "cp-%"), 0);
    });

    test("two signups racing for one slug: exactly one 201 and one 409 E_SLUG_TAKEN", async ({ client, assert }) => {
        const a = await verifiedToken(client, sms, freshPhone());
        const b = await verifiedToken(client, sms, freshPhone());
        const slug = signupSlug();
        const results = await Promise.all([create(client, { token: a, slug }), create(client, { token: b, slug })]);
        const statuses = results.map((res) => res.status()).sort();
        assert.deepEqual(statuses, [201, 409]);
        const loser = results.find((res) => res.status() === 409)!;
        assert.equal(loser.body().errors[0].code, "E_SLUG_TAKEN");
        assert.equal(loser.body().errors[0].field, "slug");
        assert.lengthOf(await admin().from("tenants").where("slug", slug), 1);
    });

    test("slug refusals keep the key usable: reserved, then taken with suggestions, then a free one", async ({
        client,
        assert,
    }) => {
        const token = await verifiedToken(client, sms, freshPhone());
        const key = idempotencyKey();

        const reserved = await create(client, { token, key, slug: "admin" });
        reserved.assertStatus(422);
        assert.equal(reserved.body().errors[0].code, "E_SLUG_RESERVED");
        assert.equal(reserved.body().errors[0].field, "slug");

        const other = await verifiedToken(client, sms, freshPhone());
        const takenSlug = signupSlug();
        (await create(client, { token: other, slug: takenSlug })).assertStatus(201);
        const taken = await create(client, { token, key, slug: takenSlug });
        taken.assertStatus(409);
        assert.equal(taken.body().errors[0].code, "E_SLUG_TAKEN");
        assert.isAbove(taken.body().errors[0].suggestions.length, 0);

        const blocked = await create(client, { token, key, slug: "digikala" });
        blocked.assertStatus(422);
        assert.equal(blocked.body().errors[0].code, "E_SLUG_BLOCKED");

        const ledger = await admin().from("signups").where("idempotency_key", key).firstOrFail();
        assert.equal(ledger.status, "failed");
        assert.equal(ledger.error_code, "E_SLUG_BLOCKED");

        (await create(client, { token, key })).assertStatus(201);
        assert.equal((await admin().from("signups").where("idempotency_key", key).firstOrFail()).status, "completed");
    });

    test("past the account cap: 403 E_SIGNUP_SHOP_CAP with limit, used and the shops to sign in to", async ({
        client,
        assert,
    }) => {
        setSignupEnv({ ACCOUNT_MAX_SHOPS: 1 });
        const phone = freshPhone();
        const first = await verifiedToken(client, sms, phone);
        const slug = signupSlug();
        (await create(client, { token: first, slug })).assertStatus(201);

        await signupBuckets().otpPhoneMinute.delete(`signup:otp:phone:1m:${phone}`);
        const second = await verifiedToken(client, sms, phone);
        const res = await create(client, { token: second });
        res.assertStatus(403);
        assert.equal(res.body().errors[0].code, "E_SIGNUP_SHOP_CAP");
        assert.equal(res.body().errors[0].limit, 1);
        assert.equal(res.body().errors[0].used, 1);
        assert.equal(res.body().errors[0].existing_shops[0].slug, slug);

        const verification = await admin().from("signup_verifications").where("phone", phone).orderBy("id", "desc").firstOrFail();
        assert.isNull(verification.token_consumed_at, "a refused create leaves the token usable");
    });

    test("an operator override on the account beats ACCOUNT_MAX_SHOPS", async ({ client }) => {
        setSignupEnv({ ACCOUNT_MAX_SHOPS: 1 });
        const phone = freshPhone();
        (await create(client, { token: await verifiedToken(client, sms, phone) })).assertStatus(201);
        await admin().from("accounts").where("phone", phone).update({ max_shops: 2 });
        await signupBuckets().otpPhoneMinute.delete(`signup:otp:phone:1m:${phone}`);
        (await create(client, { token: await verifiedToken(client, sms, phone) })).assertStatus(201);
    });

    test("a shop closed 10 days ago still counts against the cap; one closed 40 days ago does not", async ({
        client,
        assert,
    }) => {
        setSignupEnv({ ACCOUNT_MAX_SHOPS: 1 });
        const phone = freshPhone();
        const first = await create(client, { token: await verifiedToken(client, sms, phone) });
        first.assertStatus(201);
        const tenantId = first.body().data.tenant.id as number;
        const closed = (days: number) => DateTime.utc().minus({ days }).toJSDate();

        await admin()
            .from("tenants")
            .where("id", tenantId)
            .update({ status: "archived", archived_at: closed(10) });
        await signupBuckets().otpPhoneMinute.delete(`signup:otp:phone:1m:${phone}`);
        const refused = await create(client, { token: await verifiedToken(client, sms, phone) });
        refused.assertStatus(403);
        assert.equal(refused.body().errors[0].code, "E_SIGNUP_SHOP_CAP");

        await admin()
            .from("tenants")
            .where("id", tenantId)
            .update({ archived_at: closed(40) });
        await signupBuckets().otpPhoneMinute.delete(`signup:otp:phone:1m:${phone}`);
        (await create(client, { token: await verifiedToken(client, sms, phone) })).assertStatus(201);
    });

    test("two live tokens of one phone racing at the cap minus one: one 201 and one 403", async ({ client, assert }) => {
        setSignupEnv({ ACCOUNT_MAX_SHOPS: 2 });
        const phone = freshPhone();
        (await create(client, { token: await verifiedToken(client, sms, phone) })).assertStatus(201);
        await signupBuckets().otpPhoneMinute.delete(`signup:otp:phone:1m:${phone}`);
        const a = await verifiedToken(client, sms, phone);
        await signupBuckets().otpPhoneMinute.delete(`signup:otp:phone:1m:${phone}`);
        const b = await verifiedToken(client, sms, phone);

        const results = await Promise.all([create(client, { token: a }), create(client, { token: b })]);
        assert.deepEqual(results.map((res) => res.status()).sort(), [201, 403]);
        assert.equal(results.find((res) => res.status() === 403)!.body().errors[0].code, "E_SIGNUP_SHOP_CAP");
        const accounts = await admin().from("accounts").where("phone", phone);
        assert.lengthOf(accounts, 1, "one account per phone, however the creates race");
        const owned = await admin()
            .from("users")
            .where("account_id", accounts[0].id)
            .where("role", "owner")
            .countDistinct("tenant_id as total")
            .firstOrFail();
        assert.equal(Number(owned.total), 2);
    });

    test("a phone already verified on an account attaches the new shop to it, leaving its password and email alone", async ({
        client,
        assert,
    }) => {
        const phone = freshPhone();
        const existing = await AccountFactory.merge({
            email: "known@example.test",
            phone,
            phoneVerifiedAt: DateTime.utc(),
        }).create();
        const hashBefore = (await admin().from("accounts").where("id", Number(existing.id)).firstOrFail()).password_hash;

        const res = await create(client, {
            token: await verifiedToken(client, sms, phone),
            extra: { email: "other@example.test", password: "Another-Passw0rd!" },
        });
        res.assertStatus(201);
        const owner = await admin().from("users").where("tenant_id", res.body().data.tenant.id).firstOrFail();
        assert.equal(Number(owner.account_id), Number(existing.id));
        assert.equal(owner.role, "owner");
        const after = await admin().from("accounts").where("id", Number(existing.id)).firstOrFail();
        assert.equal(after.password_hash, hashBefore);
        assert.equal(after.email, "known@example.test");
        assert.lengthOf(await admin().from("accounts").where("phone", phone), 1);
    });

    test("an existing account's email with a new phone gets a new account, without that email", async ({ client, assert }) => {
        const taken = await AccountFactory.merge({ email: "taken@example.test" }).create();
        const phone = freshPhone();
        const res = await create(client, {
            token: await verifiedToken(client, sms, phone),
            extra: { email: "Taken@Example.test" },
        });
        res.assertStatus(201);
        const owner = await admin().from("users").where("tenant_id", res.body().data.tenant.id).firstOrFail();
        assert.notEqual(Number(owner.account_id), Number(taken.id), "signup never matches by email");
        const account = await admin().from("accounts").where("id", owner.account_id).firstOrFail();
        assert.equal(account.phone, phone);
        assert.isNull(account.email);
    });

    test("an account holding the phone unverified loses it and does not get the shop", async ({ client, assert }) => {
        const phone = freshPhone();
        const holder = await AccountFactory.merge({ email: "typo@example.test", phone, phoneVerifiedAt: null }).create();
        const phoneOnly = freshPhone();
        const orphan = await AccountFactory.merge({
            email: null,
            emailVerifiedAt: null,
            phone: phoneOnly,
            phoneVerifiedAt: null,
        }).create();

        const res = await create(client, { token: await verifiedToken(client, sms, phone) });
        res.assertStatus(201);
        const owner = await admin().from("users").where("tenant_id", res.body().data.tenant.id).firstOrFail();
        assert.notEqual(Number(owner.account_id), Number(holder.id));
        const stripped = await admin().from("accounts").where("id", Number(holder.id)).firstOrFail();
        assert.isNull(stripped.phone);
        assert.isNull(stripped.deactivated_at, "an account with an email left keeps working");

        await signupBuckets().otpPhoneMinute.delete(`signup:otp:phone:1m:${phoneOnly}`);
        const second = await create(client, { token: await verifiedToken(client, sms, phoneOnly) });
        second.assertStatus(201);
        const secondOwner = await admin().from("users").where("tenant_id", second.body().data.tenant.id).firstOrFail();
        assert.notEqual(Number(secondOwner.account_id), Number(orphan.id), "an unproven phone never attaches a shop");
        const orphaned = await admin().from("accounts").where("id", Number(orphan.id)).firstOrFail();
        assert.isNull(orphaned.phone);
        assert.isNotNull(orphaned.deactivated_at, "a phone-only account left without a contact is deactivated");
    });

    test("a provisioning failure rolls everything back and leaves the token and key reusable", async ({ client, assert }) => {
        const phone = freshPhone();
        const token = await verifiedToken(client, sms, phone);
        const key = idempotencyKey();
        const slug = signupSlug();
        const original = TenantProvisioningService.prototype.provisionInTrx;
        TenantProvisioningService.prototype.provisionInTrx = async function (trx, input) {
            await original.call(this, trx, input);
            throw new Error("forced failure after provisioning");
        };
        try {
            (await create(client, { token, key, slug })).assertStatus(500);
        } finally {
            TenantProvisioningService.prototype.provisionInTrx = original;
        }
        assert.lengthOf(await admin().from("tenants").where("slug", slug), 0);
        const verification = await admin().from("signup_verifications").where("phone", phone).firstOrFail();
        assert.isNull(verification.token_consumed_at);
        const failed = await admin().from("signups").where("idempotency_key", key).firstOrFail();
        assert.equal(failed.status, "failed");
        assert.equal(failed.error_code, "E_PROVISION_FAILED");

        const retry = await create(client, { token, key, slug });
        retry.assertStatus(201);
        assert.lengthOf(await admin().from("tenants").where("slug", slug), 1);
    });

    test("a plan archived under the request is 422 E_PLAN_ARCHIVED", async ({ client, assert }) => {
        const token = await verifiedToken(client, sms, freshPhone());
        const original = TenantProvisioningService.prototype.provisionInTrx;
        TenantProvisioningService.prototype.provisionInTrx = async (_trx, input) => {
            throw new PlanArchived(input.planKey);
        };
        try {
            const res = await create(client, { token });
            res.assertStatus(422);
            assert.equal(res.body().errors[0].code, "E_PLAN_ARCHIVED");
        } finally {
            TenantProvisioningService.prototype.provisionInTrx = original;
        }
    });

    test("review mode provisions the shop with the storefront paused for review", async ({ client, assert }) => {
        setSignupEnv({ SIGNUP_MODE: "review" });
        const token = await verifiedToken(client, sms, freshPhone());
        const res = await create(client, { token });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.status, "pending_review");
        const tenant = await admin().from("tenants").where("id", res.body().data.tenant.id).firstOrFail();
        assert.equal(tenant.status, "active");
        assert.isTrue(tenant.maintenance_mode);
        assert.equal(tenant.attributes.pause.reason, "signup_review");
        assert.equal(tenant.attributes.signup.mode, "review");
        const event = await admin()
            .from("tenant_lifecycle_events")
            .where("tenant_id", Number(tenant.id))
            .where("kind", "maintenance_on")
            .first();
        assert.exists(event);
    });

    test("closing signup refuses a create even with a live token", async ({ client, assert }) => {
        const token = await verifiedToken(client, sms, freshPhone());
        setSignupEnv({ SIGNUP_MODE: "closed" });
        const res = await create(client, { token });
        res.assertStatus(503);
        assert.equal(res.body().errors[0].code, "E_SIGNUP_PAUSED");
    });

    test("an Idempotency-Key is required and the terms must be accepted", async ({ client, assert }) => {
        const token = await verifiedToken(client, sms, freshPhone());
        const missing = await client
            .post(ENDPOINT)
            .json({ verification_token: token, shop_name: "Shop", slug: signupSlug(), accept_terms: true });
        missing.assertStatus(422);
        assert.equal(missing.body().errors[0].code, "E_IDEMPOTENCY_KEY_REQUIRED");

        (await create(client, { token, extra: { accept_terms: false } })).assertStatus(422);
        (await create(client, { token, extra: { shop_name: "x" } })).assertStatus(422);
        assert.lengthOf(await admin().from("tenants").whereILike("slug", "cp-%"), 0);
    });
});
