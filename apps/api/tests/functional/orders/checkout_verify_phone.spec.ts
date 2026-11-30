import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import Customer from "#models/customer";
import CustomerAddress from "#models/customer_address";
import Order from "#models/order";
import PaymentGateway from "#models/payment_gateway";
import User from "#models/user";
import { mockSmsGateway } from "#services/mock_sms/mock_sms_gateway";
import { otpLimits } from "#services/otp_service";
import { createTaxableProduct } from "#tests/helpers/cart";
import {
    clearTenantSettings,
    deliveries,
    resetMessaging,
    restoreMessagingDefaults,
    setTenantSetting,
} from "#tests/helpers/messaging";
import { iranRegionId, resetPhase05 } from "#tests/helpers/orders";
import { cartTokenFrom, createShopper } from "#tests/helpers/shopper";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

import { createAdmin } from "../catalog/helpers.js";

const VERIFY = "/api/v1/checkout/verify-phone";
const OTHER_TENANT_ID = 100_013;
const OTHER_TENANT_SLUG = "verify-phone-tenant-b";

let seq = 0;

/** A fresh, never-used mobile for this run (users persist across specs). */
function freshPhone(): string {
    seq += 1;
    return `0935${String((Date.now() + seq * 7919) % 10_000_000).padStart(7, "0")}`;
}

/** Ask for a code the real way and read it off the mock SMS gateway. */
async function requestCode(client: ApiClient, phone: string): Promise<string> {
    (await client.post("/api/v1/auth/otp/request").json({ identifier: phone, channel: "sms" })).assertStatus(200);
    const otp = mockSmsGateway.list({ phone })[0]?.otp;
    if (!otp) throw new Error(`no OTP texted to ${phone}`);
    return otp;
}

/** A guest cart with one product, shipped to Tehran, with the typed address + COD on its draft. */
async function guestCheckoutReady(
    client: ApiClient,
    opts: { firstName?: string; lastName?: string; phone: string; email?: string | null; line?: string },
): Promise<string> {
    const product = await createTaxableProduct({ regularPrice: 1_000_000 });
    const regionId = await iranRegionId();
    const gateway = await PaymentGateway.findByOrFail("code", "cod");
    const seeded = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
    const token = cartTokenFrom(seeded);
    await client
        .post("/api/v1/cart/customer")
        .cookie("cart_token", token)
        .json({ country: "IR", region_id: regionId, postcode: "1234567890" });
    const address = {
        first_name: opts.firstName ?? "مریم",
        last_name: opts.lastName ?? "رضایی",
        address_line_1: opts.line ?? "خیابان ولیعصر، کوچه ۱",
        city: "تهران",
        country: "IR",
        region_id: regionId,
        postcode: "1234567890",
        phone: opts.phone,
        email: opts.email ?? null,
    };
    const put = await client
        .put("/api/v1/checkout")
        .cookie("cart_token", token)
        .json({ billing_address: address, shipping_address: address, payment_gateway_id: Number(gateway.id) });
    put.assertStatus(200);
    return token;
}

/** A placed guest order (no customer) whose billing phone is `phone`, written straight to the table. */
async function seedGuestOrder(tenantId: number, phone: string, status = "on_hold"): Promise<number> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const [row] = await admin
        .table("orders")
        .insert({
            tenant_id: tenantId,
            order_number: 7_000_000 + Math.floor(Math.random() * 2_000_000),
            status,
            customer_id: null,
            currency: "IRR",
            currency_display: "IRT",
            prices_include_tax: true,
            created_via: "checkout",
            items_total: 500_000,
            grand_total: 500_000,
            created_at: now,
            updated_at: now,
        })
        .returning(["id"]);
    await admin.table("order_addresses").insert({
        tenant_id: tenantId,
        order_id: Number(row.id),
        kind: "billing",
        first_name: "Guest",
        last_name: "Buyer",
        address_line_1: "Somewhere 1",
        city: "Tehran",
        country: "IR",
        phone,
        created_at: now,
        updated_at: now,
    });
    return Number(row.id);
}

async function ensureOtherTenant(): Promise<void> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const plan = await admin.from("plans").where("key", "starter").firstOrFail();
    await admin
        .table("tenants")
        .insert({
            id: OTHER_TENANT_ID,
            slug: OTHER_TENANT_SLUG,
            name: "Verify Phone Tenant B",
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

async function customerIdOf(orderId: number): Promise<number | null> {
    const row = await db.connection("postgres_admin").from("orders").where("id", orderId).select("customer_id").first();
    return row?.customer_id === null || row?.customer_id === undefined ? null : Number(row.customer_id);
}

test.group("POST /api/v1/checkout/verify-phone (guest buyer → account)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await resetMessaging();
        await clearTenantSettings("checkout");
        await ensureOtherTenant();
    });
    group.teardown(() => restoreMessagingDefaults());

    test("the shop's setting is public and on by default", async ({ client, assert }) => {
        const on = await client.get("/api/v1/storefront/checkout-settings");
        on.assertStatus(200);
        on.assertAgainstApiSpec();
        assert.isTrue(on.body().data.guest_auto_account);
    });

    test("the public setting follows the shop's switch", async ({ client, assert }) => {
        await setTenantSetting("checkout", "guest_auto_account", false, "boolean");
        const off = await client.get("/api/v1/storefront/checkout-settings");
        assert.isFalse(off.body().data.guest_auto_account);
    });

    test("the admin switch lives in the checkout settings group (same value is a no-op)", async ({ client, assert }) => {
        const admin = await createAdmin();
        const read = await client.get("/api/v1/admin/settings/checkout").loginAs(admin);
        read.assertStatus(200);
        read.assertAgainstApiSpec();
        assert.isTrue(read.body().data.values.guest_auto_account);

        const off = await client
            .patch("/api/v1/admin/settings/checkout")
            .loginAs(admin)
            .json({ values: { guest_auto_account: false } });
        off.assertStatus(200);
        off.assertAgainstApiSpec();
        assert.isFalse(off.body().data.values.guest_auto_account);
        await client
            .patch("/api/v1/admin/settings/checkout")
            .loginAs(admin)
            .json({ values: { guest_auto_account: false } });
        const audits = await db.connection("postgres_admin").from("admin_audit_log").where("action", "settings.checkout.patch");
        assert.lengthOf(audits, 1);

        const storefront = await client.get("/api/v1/storefront/checkout-settings");
        assert.isFalse(storefront.body().data.guest_auto_account);
    });

    test("a new phone creates the account, files the address, and the order belongs to it", async ({ client, assert }) => {
        const phone = freshPhone();
        const cart = await guestCheckoutReady(client, { phone, email: `new-${phone}@example.test` });
        const code = await requestCode(client, phone);

        const verify = await client.post(VERIFY).cookie("cart_token", cart).json({ phone, code });
        verify.assertStatus(200);
        verify.assertAgainstApiSpec();
        const body = verify.body().data;
        assert.isTrue(body.account.created);
        assert.isTrue(body.account.address_saved);
        assert.equal(body.account.claimed_orders, 0);
        const bearer = `Bearer ${body.token.value as string}`;

        const user = await User.query().where("phone", phone).where("tenant_id", TEST_TENANT_ID).firstOrFail();
        const customer = await Customer.query().where("user_id", Number(user.id)).firstOrFail();
        assert.equal(customer.firstName, "مریم");
        assert.equal(customer.lastName, "رضایی");
        assert.equal(customer.phone, `+98${phone.slice(1)}`);
        assert.equal(customer.acquisitionChannel, "checkout");
        assert.isNull(user.email, "an unverified email never becomes the sign-in email");

        const book = await CustomerAddress.query().where("customer_id", Number(customer.id));
        assert.lengthOf(book, 1);
        assert.isTrue(book[0]!.isDefault);

        const submit = await client
            .post("/api/v1/checkout/submit")
            .header("Authorization", bearer)
            .header("Idempotency-Key", `vp-${phone}`);
        submit.assertStatus(200);
        submit.assertAgainstApiSpec();
        assert.equal(Number(submit.body().data.customer_id), Number(customer.id));

        /** The submit keeps its idempotency: a replay returns the same order. */
        const replay = await client
            .post("/api/v1/checkout/submit")
            .header("Authorization", bearer)
            .header("Idempotency-Key", `vp-${phone}`);
        replay.assertStatus(200);
        assert.equal(replay.body().data.id, submit.body().data.id);

        const mine = await client.get("/api/v1/account/orders").header("Authorization", bearer);
        mine.assertStatus(200);
        assert.include(
            (mine.body().data as Array<{ id: number }>).map((o) => o.id),
            submit.body().data.id,
        );

        const welcome = await deliveries({ type: "account_welcome" });
        assert.sameMembers(
            welcome.map((row) => row.channel),
            ["sms", "email"],
        );
        assert.lengthOf(await deliveries({ type: "email_verification" }), 1);
    });

    test("an existing phone signs in; the profile and saved addresses stay as they were", async ({ client, assert }) => {
        const { user, customer, phone } = await createShopper({ phone: freshPhone() });
        await CustomerAddress.create({
            customerId: customer.id,
            kind: "shipping",
            firstName: "سارا",
            lastName: "کریمی",
            addressLine1: "نشانی قبلی",
            city: "تهران",
            country: "IR",
            isDefault: true,
        });
        const cart = await guestCheckoutReady(client, { phone, firstName: "نام", lastName: "دیگر", line: "نشانی تازه" });
        const code = await requestCode(client, phone);

        const verify = await client.post(VERIFY).cookie("cart_token", cart).json({ phone, code });
        verify.assertStatus(200);
        verify.assertAgainstApiSpec();
        assert.isFalse(verify.body().data.account.created);
        assert.equal(verify.body().data.user.id, Number(user.id));

        await customer.refresh();
        assert.equal(customer.firstName, "سارا");
        assert.equal(customer.lastName, "کریمی");
        const book = await CustomerAddress.query().where("customer_id", Number(customer.id)).orderBy("id", "asc");
        assert.lengthOf(book, 2, "the new address is added beside the old one");
        assert.isTrue(book[0]!.isDefault, "the shopper's default stays");
        assert.isFalse(book[1]!.isDefault);
        assert.lengthOf(await deliveries({ type: "account_welcome" }), 0, "no welcome for a returning shopper");

        /** Same address again → not duplicated. */
        const cart2 = await guestCheckoutReady(client, { phone, firstName: "نام", lastName: "دیگر", line: "نشانی تازه" });
        const code2 = await requestCode(client, phone);
        const again = await client.post(VERIFY).cookie("cart_token", cart2).json({ phone, code: code2 });
        again.assertStatus(200);
        assert.isFalse(again.body().data.account.address_saved);
        assert.lengthOf(await CustomerAddress.query().where("customer_id", Number(customer.id)), 2);
    });

    test("a wrong or expired code is refused and changes nothing", async ({ client, assert }) => {
        const phone = freshPhone();
        const cart = await guestCheckoutReady(client, { phone });
        const code = await requestCode(client, phone);
        const wrong = code === "000000" ? "111111" : "000000";

        const refused = await client.post(VERIFY).cookie("cart_token", cart).json({ phone, code: wrong });
        refused.assertStatus(422);
        assert.equal(refused.body().errors[0].code, "E_INVALID_OTP");

        await db
            .connection("postgres_admin")
            .from("otp_codes")
            .where("identifier", phone)
            .update({
                expires_at: DateTime.utc().minus({ minutes: 1 }).toSQL(),
            });
        const expired = await client.post(VERIFY).cookie("cart_token", cart).json({ phone, code });
        expired.assertStatus(422);
        assert.equal(expired.body().errors[0].code, "E_INVALID_OTP");

        assert.isNull(await User.query().where("phone", phone).first());
        const cartView = await client.get("/api/v1/cart").cookie("cart_token", cart);
        assert.isNull(cartView.body().data.customer_id, "the cart stays a guest cart");
        assert.lengthOf(cartView.body().data.items, 1, "and keeps its items");
    });

    test("a code for one phone never verifies another (no unverified sign-in or claim)", async ({ client, assert }) => {
        const victim = await createShopper({ phone: freshPhone() });
        const pastOrder = await seedGuestOrder(TEST_TENANT_ID, victim.phone);
        const attacker = freshPhone();
        const cart = await guestCheckoutReady(client, { phone: victim.phone });
        const code = await requestCode(client, attacker);

        const response = await client.post(VERIFY).cookie("cart_token", cart).json({ phone: victim.phone, code });
        response.assertStatus(422);
        assert.notProperty(response.body(), "data");
        assert.isNull(await customerIdOf(pastOrder), "the victim's guest order is not claimed");
        assert.isNull(await User.query().where("phone", attacker).first());

        /** Submitting as a guest with someone else's phone stays a guest order, never theirs. */
        const submit = await client
            .post("/api/v1/checkout/submit")
            .cookie("cart_token", cart)
            .header("Idempotency-Key", `g-${attacker}`);
        submit.assertStatus(200);
        assert.isNull(submit.body().data.customer_id);
    });

    test("turned off: no account is made, and guest checkout works as before", async ({ client, assert }) => {
        await setTenantSetting("checkout", "guest_auto_account", false, "boolean");
        const phone = freshPhone();
        const cart = await guestCheckoutReady(client, { phone });
        const code = await requestCode(client, phone);

        const refused = await client.post(VERIFY).cookie("cart_token", cart).json({ phone, code });
        refused.assertStatus(403);
        assert.equal(refused.body().errors[0].code, "E_GUEST_ACCOUNT_DISABLED");
        assert.isNull(await User.query().where("phone", phone).first());

        const submit = await client
            .post("/api/v1/checkout/submit")
            .cookie("cart_token", cart)
            .header("Idempotency-Key", `off-${phone}`);
        submit.assertStatus(200);
        assert.isNull(submit.body().data.customer_id);
    });

    test("past guest orders with the verified phone are claimed exactly once, never across shops", async ({ client, assert }) => {
        const phone = freshPhone();
        const spelledDifferently = `+98 ${phone.slice(1, 4)} ${phone.slice(4)}`;
        const mine = await seedGuestOrder(TEST_TENANT_ID, spelledDifferently);
        const draft = await seedGuestOrder(TEST_TENANT_ID, phone, "draft");
        const someoneElse = await seedGuestOrder(TEST_TENANT_ID, freshPhone());
        const otherShop = await seedGuestOrder(OTHER_TENANT_ID, phone);
        const similar = await seedGuestOrder(TEST_TENANT_ID, `1${phone}`);

        const cart = await guestCheckoutReady(client, { phone });
        const code = await requestCode(client, phone);
        const verify = await client.post(VERIFY).cookie("cart_token", cart).json({ phone, code });
        verify.assertStatus(200);
        assert.equal(verify.body().data.account.claimed_orders, 1);

        const customer = await Customer.query()
            .whereHas("user", (q) => q.where("phone", phone))
            .firstOrFail();
        assert.equal(await customerIdOf(mine), Number(customer.id));
        assert.isNull(await customerIdOf(draft), "drafts are never claimed");
        assert.isNull(await customerIdOf(someoneElse));
        assert.isNull(await customerIdOf(otherShop), "another shop's order with the same phone stays put");
        assert.isNull(await customerIdOf(similar), "a phone that merely contains the number does not match");

        const notes = await db.connection("postgres_admin").from("order_notes").where("order_id", mine);
        assert.lengthOf(notes, 1);
        assert.equal(notes[0].visibility, "internal");
        const audit = await db
            .connection("postgres_admin")
            .from("admin_audit_log")
            .where("action", "customer.guest_orders_claimed")
            .where("entity_id", Number(customer.id));
        assert.lengthOf(audit, 1);

        /** A normal OTP sign-in later finds nothing more to claim — no second note, no second audit row. */
        const login = await requestCode(client, phone);
        (await client.post("/api/v1/auth/otp/verify").json({ identifier: phone, code: login })).assertStatus(200);
        assert.lengthOf(await db.connection("postgres_admin").from("order_notes").where("order_id", mine), 1);
        assert.lengthOf(
            await db
                .connection("postgres_admin")
                .from("admin_audit_log")
                .where("action", "customer.guest_orders_claimed")
                .where("entity_id", Number(customer.id)),
            1,
        );
    });

    test("a normal OTP sign-in claims the phone's past guest orders too", async ({ client, assert }) => {
        const phone = freshPhone();
        const past = await seedGuestOrder(TEST_TENANT_ID, phone, "processing");
        const code = await requestCode(client, phone);
        const verify = await client.post("/api/v1/auth/otp/verify").json({ identifier: `+98${phone.slice(1)}`, code });
        verify.assertStatus(200);

        const orders = await client
            .get("/api/v1/account/orders")
            .header("Authorization", `Bearer ${verify.body().data.token.value as string}`);
        orders.assertStatus(200);
        assert.include(
            (orders.body().data as Array<{ id: number }>).map((o) => o.id),
            past,
        );
        assert.isNotNull(await customerIdOf(past));
        const order = await Order.findOrFail(past);
        assert.isNotNull(order.customerId);
    });

    test("rate limits hold: codes per phone and wrong guesses lock the number", async ({ client, assert }) => {
        const phone = freshPhone();
        for (let i = 0; i < otpLimits.requestsPerWindow; i += 1) {
            (
                await client
                    .post("/api/v1/auth/otp/request")
                    .header("X-Forwarded-For", `198.51.100.${i + 1}`)
                    .json({ identifier: phone, channel: "sms" })
            ).assertStatus(200);
        }
        const tooMany = await client
            .post("/api/v1/auth/otp/request")
            .header("X-Forwarded-For", "198.51.100.50")
            .json({ identifier: phone, channel: "sms" });
        tooMany.assertStatus(429);

        otpLimits.failuresBeforeLockout = 2;
        const cart = await guestCheckoutReady(client, { phone });
        for (let i = 0; i < 2; i += 1) {
            await client
                .post(VERIFY)
                .header("X-Forwarded-For", `198.51.100.${60 + i}`)
                .cookie("cart_token", cart)
                .json({ phone, code: "000001" });
        }
        const locked = await client
            .post(VERIFY)
            .header("X-Forwarded-For", "198.51.100.70")
            .cookie("cart_token", cart)
            .json({ phone, code: "000002" });
        locked.assertStatus(429);
        assert.equal(locked.body().errors[0].code, "E_OTP_LOCKED");
        assert.exists(locked.header("retry-after"));
        assert.isNull(await User.query().where("phone", phone).first());
    });

    test("a signed-in shopper is refused (409): they never go through this step", async ({ client, assert }) => {
        const { user, phone } = await createShopper({ phone: freshPhone() });
        const response = await client.post(VERIFY).loginAs(user).json({ phone, code: "123456" });
        response.assertStatus(409);
        assert.equal(response.body().errors[0].code, "E_ALREADY_SIGNED_IN");
    });

    test("an invalid phone is a 422 before any code is checked", async ({ client, assert }) => {
        const response = await client.post(VERIFY).json({ phone: "02112345678", code: "123456" });
        response.assertStatus(422);
        assert.equal(response.body().errors[0].code, "E_PHONE_INVALID");
    });
});
