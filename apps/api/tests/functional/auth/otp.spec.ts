import hash from "@adonisjs/core/services/hash";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";
import { randomInt } from "node:crypto";

import User from "#models/user";
import { createMember, makeUser } from "#tests/helpers/members";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const SECOND_TENANT_ID = 100_001;
const SECOND_TENANT_SLUG = "otp-tenant-b";

/** Seed a verifiable OTP row directly (the SMS log driver never exposes the plaintext). */
async function seedOtp(tenantId: number, identifier: string, code: string): Promise<void> {
    const now = DateTime.utc().toSQL()!;
    await db
        .connection("postgres_admin")
        .table("otp_codes")
        .insert({
            tenant_id: tenantId,
            identifier,
            channel: "sms",
            purpose: "login",
            code_hash: await hash.make(code),
            expires_at: DateTime.utc().plus({ minutes: 5 }).toSQL()!,
            attempts: 0,
            consumed_at: null,
            created_at: now,
        });
}

/** A second active tenant so cross-tenant isolation can be exercised over HTTP. */
async function ensureSecondTenant(): Promise<void> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const plan = await admin.from("plans").where("key", "starter").firstOrFail();
    await admin
        .table("tenants")
        .insert({
            id: SECOND_TENANT_ID,
            slug: SECOND_TENANT_SLUG,
            name: "OTP Tenant B",
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "default",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .ignore();
}

test.group("Auth OTP", (group) => {
    group.each.setup(async () => {
        await ensureSecondTenant();
        /**
         * Clear stale codes only. Each test uses distinct identifiers, so user rows never collide
         * across tests; deleting users in the shared test tenant would cascade-fail against rows
         * other specs left behind.
         */
        await db.connection("postgres_admin").from("otp_codes").delete();
    });

    test("request and verify are 404 when no shop resolves, not a server error", async ({ client, assert }) => {
        for (const path of ["/api/v1/auth/otp/request", "/api/v1/auth/otp/verify"]) {
            const res = await client
                .post(path)
                .header("X-Raayti-Tenant", "")
                .header("Host", "no-shop.invalid")
                .json({ identifier: "09120000000", code: "11111" });
            assert.equal(res.status(), 404, path);
            assert.equal(res.body().errors[0].code, "E_TENANT_NOT_FOUND");
        }
    });

    test("request returns 200 for an unknown identifier (no enumeration)", async ({ client, assert }) => {
        const response = await client.post("/api/v1/auth/otp/request").json({ identifier: "09120009999", channel: "sms" });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.isNumber(response.body().data.expires_in);
    });

    test("verify mints a bearer token that authenticates /auth/me", async ({ client, assert }) => {
        const identifier = "09121110000";
        await seedOtp(TEST_TENANT_ID, identifier, "123456");

        const verify = await client.post("/api/v1/auth/otp/verify").json({ identifier, code: "123456" });
        verify.assertStatus(200);
        verify.assertAgainstApiSpec();
        const token = verify.body().data.token.value as string;
        assert.isString(token);

        const me = await client.get("/api/v1/auth/me").header("Authorization", `Bearer ${token}`);
        me.assertStatus(200);
        me.assertAgainstApiSpec();
        assert.equal(me.body().user.id, verify.body().data.user.id);
    });

    test("an OTP sign-up gets a customer profile, so cart and account work right away", async ({ client, assert }) => {
        const identifier = `0912${String(Date.now()).slice(-7)}`;
        await seedOtp(TEST_TENANT_ID, identifier, "123456");

        const verify = await client.post("/api/v1/auth/otp/verify").json({ identifier, code: "123456" });
        verify.assertStatus(200);
        const token = verify.body().data.token.value as string;

        const me = await client.get("/api/v1/account/me").header("Authorization", `Bearer ${token}`);
        me.assertStatus(200);
        me.assertAgainstApiSpec();
        assert.isNotNull(me.body().customer);
        assert.include(String(me.body().customer.phone), identifier.slice(1));

        const cart = await client.get("/api/v1/cart").header("Authorization", `Bearer ${token}`);
        cart.assertStatus(200);
        assert.equal(cart.body().data.customer_id, Number(me.body().customer.id));

        const orders = await client.get("/api/v1/account/orders").header("Authorization", `Bearer ${token}`);
        orders.assertStatus(200);

        await seedOtp(TEST_TENANT_ID, identifier, "654321");
        const again = await client.post("/api/v1/auth/otp/verify").json({ identifier, code: "654321" });
        again.assertStatus(200);
        const rows = await db
            .connection("postgres_admin")
            .from("customers")
            .where("user_id", Number(verify.body().data.user.id))
            .count("* as c");
        assert.equal(Number(rows[0].c), 1, "signing in again never duplicates the customer");
    });

    test("invalid code returns 422 without minting a token", async ({ client }) => {
        const identifier = "09121110001";
        await seedOtp(TEST_TENANT_ID, identifier, "123456");
        const response = await client.post("/api/v1/auth/otp/verify").json({ identifier, code: "000000" });
        response.assertStatus(422);
    });

    test("same phone at tenant A and tenant B yields two distinct users", async ({ client, assert }) => {
        const identifier = "09125550000";
        await seedOtp(TEST_TENANT_ID, identifier, "123456");
        await seedOtp(SECOND_TENANT_ID, identifier, "123456");

        const a = await client
            .post("/api/v1/auth/otp/verify")
            .header("X-Raayti-Tenant", TEST_TENANT_SLUG)
            .json({ identifier, code: "123456" });
        a.assertStatus(200);

        const b = await client
            .post("/api/v1/auth/otp/verify")
            .header("X-Raayti-Tenant", SECOND_TENANT_SLUG)
            .json({ identifier, code: "123456" });
        b.assertStatus(200);

        const idA = String(a.body().data.user.id);
        const idB = String(b.body().data.user.id);
        assert.notEqual(idA, idB, "the same phone must resolve to a distinct user per tenant");

        const userA = await User.query({ client: db.connection("postgres_admin") })
            .where("id", idA)
            .firstOrFail();
        const userB = await User.query({ client: db.connection("postgres_admin") })
            .where("id", idB)
            .firstOrFail();
        assert.equal(Number(userA.tenantId), TEST_TENANT_ID);
        assert.equal(Number(userB.tenantId), SECOND_TENANT_ID);
    });

    test("email + password login still works", async ({ client }) => {
        const user = await makeUser({
            email: "otp-login@raayti.dev",
            passwordHash: "Passw0rd1!",
            role: "customer",
            locale: "fa",
        });
        await db
            .connection("postgres_admin")
            .table("customers")
            .insert({
                tenant_id: TEST_TENANT_ID,
                user_id: Number(user.id),
                first_name: "O",
                last_name: "L",
                created_at: DateTime.utc().toSQL()!,
                updated_at: DateTime.utc().toSQL()!,
            });

        const response = await client.post("/api/v1/auth/login").json({ email: "otp-login@raayti.dev", password: "Passw0rd1!" });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
    });
});

/** A live owner of the test shop whose account holds a random normalised mobile. */
async function createOwnerWithPhone(): Promise<{ id: number; phone: string }> {
    const phone = `093${randomInt(10_000_000, 99_999_999)}`;
    const owner = await createMember({ role: "owner", email: `otp-owner-${phone}@raayti.dev`, phone });
    return { id: Number(owner.id), phone };
}

async function codeRows(identifier: string): Promise<number> {
    const rows = await db.connection("postgres_admin").from("otp_codes").where("identifier", identifier);
    return rows.length;
}

/**
 * Staff sign in through their global account (`docs/multi-workspace.md` §2.3): the tenant OTP is for
 * shoppers only. The former `admin` audience is refused, and a staff member's phone at the storefront
 * is a separate shopper identity, never the membership.
 */
test.group("Auth OTP — shoppers only", (group) => {
    group.each.setup(async () => {
        await db.connection("postgres_admin").from("otp_codes").delete();
    });

    test("the admin audience is refused with 422 on request and verify, and no code is sent", async ({ client, assert }) => {
        const owner = await createOwnerWithPhone();

        const request = await client
            .post("/api/v1/auth/otp/request")
            .json({ identifier: owner.phone, channel: "sms", audience: "admin" });
        request.assertStatus(422);
        assert.equal(await codeRows(owner.phone), 0);

        await seedOtp(TEST_TENANT_ID, owner.phone, "246810");
        const verify = await client
            .post("/api/v1/auth/otp/verify")
            .json({ identifier: owner.phone, code: "246810", audience: "admin" });
        verify.assertStatus(422);
        const tokens = await db.connection("postgres_admin").from("auth_access_tokens").where("tokenable_id", owner.id);
        assert.lengthOf(tokens, 0);
    });

    test("an owner's phone at the storefront signs in a separate shopper, never the membership", async ({ client, assert }) => {
        const owner = await createOwnerWithPhone();
        await seedOtp(TEST_TENANT_ID, owner.phone, "998877");

        const res = await client.post("/api/v1/auth/otp/verify").json({ identifier: owner.phone, code: "998877" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const userId = Number(res.body().data.user.id);
        assert.notEqual(userId, owner.id);
        const row = await db.connection("postgres_admin").from("users").where("id", userId).first();
        assert.equal(row.role, "customer");
        assert.equal(row.phone, owner.phone);
        const ownerTokens = await db.connection("postgres_admin").from("auth_access_tokens").where("tokenable_id", owner.id);
        assert.lengthOf(ownerTokens, 0);
    });

    test("an owner's account email does not reach the membership through email + password login", async ({ client, assert }) => {
        const phone = `093${randomInt(10_000_000, 99_999_999)}`;
        const email = `otp-owner-login-${phone}@raayti.dev`;
        await createMember({ role: "owner", email, phone, password: "Passw0rd1!" });

        const res = await client.post("/api/v1/auth/login").json({ email, password: "Passw0rd1!" });
        assert.notEqual(res.status(), 200);
    });
});
