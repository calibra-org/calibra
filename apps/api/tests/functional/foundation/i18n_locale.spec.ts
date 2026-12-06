import { test } from "@japa/runner";

import User from "#models/user";

/**
 * End-to-end check that error copy follows `Accept-Language`. These paths used to look up keys
 * without the `messages.` file prefix, so every locale got the hard-coded English fallback.
 */
test.group("i18n: errors render in the requested locale", () => {
    test("invalid OTP renders Persian for fa and English for en", async ({ client, assert }) => {
        const body = { identifier: "09121119901", code: "000000" };

        const fa = await client.post("/api/v1/auth/otp/verify").header("Accept-Language", "fa").json(body);
        fa.assertStatus(422);
        assert.equal(fa.body().errors[0].code, "E_INVALID_OTP");
        assert.equal(fa.body().errors[0].message, "کد واردشده نامعتبر است یا منقضی شده است.");

        const en = await client.post("/api/v1/auth/otp/verify").header("Accept-Language", "en").json(body);
        en.assertStatus(422);
        assert.equal(en.body().errors[0].message, "Invalid or expired code.");
    });

    test("non-admin on an admin route gets the Persian 403 message by default", async ({ client, assert }) => {
        const user = await User.create({
            email: `i18n-plain-${Date.now()}@raayti.dev`,
            passwordHash: "Passw0rd1!",
            role: "customer",
            locale: "fa",
        });

        const response = await client.get("/api/v1/admin/coupons/counts").withGuard("api").loginAs(user);
        response.assertStatus(403);
        assert.equal(response.body().code, "E_FORBIDDEN_ADMIN");
        assert.equal(response.body().message, "فقط اعضای تیم فروشگاه به پنل مدیریت دسترسی دارند.");
    });

    test("unauthenticated 401 from the auth guard follows Accept-Language", async ({ client, assert }) => {
        const fa = await client.get("/api/v1/admin/coupons/counts").header("Accept-Language", "fa");
        fa.assertStatus(401);
        assert.equal(fa.body().errors[0].message, "ابتدا باید وارد شوید.");

        const en = await client.get("/api/v1/admin/coupons/counts").header("Accept-Language", "en");
        en.assertStatus(401);
        assert.equal(en.body().errors[0].message, "Unauthorized access");
    });
});
