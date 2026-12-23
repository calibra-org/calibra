import { test } from "@japa/runner";

import { SIGNUP_LIMITS } from "#start/limiter";
import { admin, freePlanKey, operatorToken, provisionShop, resetPlatformFixtures } from "#tests/helpers/platform";
import { clearSignupEnv, setSignupEnv, signupSlug } from "#tests/helpers/signup";

/**
 * E2 `GET /api/v1/signup/slug-check` (PLAN P8.4, design 05 §3.2, §8 Phase 1): available, taken (an
 * archived shop's slug included), reserved, blocked, invalid, normalisation, suggestions that are
 * themselves free, and the per-IP budget.
 */
const ENDPOINT = "/api/v1/signup/slug-check";

test.group("Signup / slug check", (group) => {
    group.each.setup(async () => {
        await resetPlatformFixtures();
        clearSignupEnv();
        setSignupEnv({ SIGNUP_MODE: "open" });
        return () => clearSignupEnv();
    });

    test("a free slug is available, normalised from what was typed", async ({ client, assert }) => {
        const slug = signupSlug();
        const res = await client.get(ENDPOINT).qs({ slug: `  ${slug.toUpperCase().replace("-", " ")} ` });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(res.body().data, { slug, available: true, reason: null, suggestions: [] });
    });

    test("a taken slug, even of an archived shop, is taken with free suggestions", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = signupSlug();
        const shop = await provisionShop(client, pat, slug, { plan_key: await freePlanKey() });
        await admin().from("tenants").where("id", shop.id).update({ status: "archived", archived_at: new Date() });

        const res = await client.get(ENDPOINT).qs({ slug });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.available, false);
        assert.equal(data.reason, "taken");
        assert.lengthOf(data.suggestions, 3);
        for (const suggestion of data.suggestions) {
            const check = await client.get(ENDPOINT).qs({ slug: suggestion });
            assert.equal(check.body().data.available, true, suggestion);
        }
    });

    test("{reason}: {slug}")
        .with([
            { slug: "admin", reason: "reserved" },
            { slug: "digikala", reason: "blocked" },
            { slug: "xn--mgbaa", reason: "blocked" },
            { slug: "shop-0912", reason: "blocked" },
            { slug: "ab", reason: "too_short" },
            { slug: "a".repeat(31), reason: "too_long" },
            { slug: "گل‌فروشی", reason: "invalid" },
        ])
        .run(async ({ client, assert }, row) => {
            const res = await client.get(ENDPOINT).qs({ slug: row.slug });
            res.assertStatus(200);
            res.assertAgainstApiSpec();
            assert.equal(res.body().data.available, false);
            assert.equal(res.body().data.reason, row.reason);
        });

    test("SIGNUP_BLOCKED_SLUGS extends the code's list", async ({ client, assert }) => {
        setSignupEnv({ SIGNUP_BLOCKED_SLUGS: "daneh,dam" });
        const res = await client.get(ENDPOINT).qs({ slug: "daneh" });
        assert.equal(res.body().data.reason, "blocked");
    });

    test("a missing slug is a validation 422", async ({ client }) => {
        (await client.get(ENDPOINT)).assertStatus(422);
    });

    test("a set number of checks a minute per IP, then 429 E_SIGNUP_RATE_LIMITED", async ({ client, assert }) => {
        for (let i = 0; i < SIGNUP_LIMITS.slugCheckPerMinute; i += 1) {
            (await client.get(ENDPOINT).qs({ slug: "bahar" })).assertStatus(200);
        }
        const res = await client.get(ENDPOINT).qs({ slug: "bahar" });
        res.assertStatus(429);
        assert.equal(res.body().errors[0].code, "E_SIGNUP_RATE_LIMITED");
        assert.exists(res.header("retry-after"));
    });
});
