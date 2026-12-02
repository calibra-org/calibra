import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import Customer from "#models/customer";
import Product from "#models/product";
import ProductReview from "#models/product_review";
import ProductTranslation from "#models/product_translation";
import User from "#models/user";
import { fixedStatementCount, payloadBytes, recordStatements, requestStatements } from "#tests/helpers/statements";
import { TEST_TENANT_SLUG } from "#tests/helpers/tenant";

/**
 * Functional coverage for the admin reviews moderation list. The TableView migration returned the
 * raw transformer collection as `data` instead of resolving it through `collection()`, so the
 * envelope was `{ data: { $type: "collection", … } }` — invalid against the OpenAPI schema and
 * un-mappable by the FE. `assertAgainstApiSpec()` on a populated list is what pins the fix.
 */

async function createAdmin(email = "admin@reviews.test") {
    const user = await User.create({ email, passwordHash: "Passw0rd1!", role: "admin", locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "Admin", lastName: "User", countryDefault: "IR" });
    return user;
}

async function createCustomerUser(email = "customer@reviews.test") {
    const user = await User.create({ email, passwordHash: "Passw0rd1!", role: "customer", locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "C", lastName: "U", countryDefault: "IR" });
    return user;
}

async function resetState() {
    await db.rawQuery(`TRUNCATE TABLE "product_reviews" RESTART IDENTITY CASCADE`);
    await db.rawQuery(`TRUNCATE TABLE "products" RESTART IDENTITY CASCADE`);
    await db.rawQuery(`TRUNCATE TABLE "users" RESTART IDENTITY CASCADE`);
    await cache.clear();
}

async function seedReview(status: "pending" | "approved" | "spam" | "trash" = "pending", existing?: Product) {
    const product = existing ?? new Product();
    if (!existing) {
        product.type = "simple";
        product.status = "publish";
        product.catalogVisibility = "visible";
        await product.save();
    }
    const review = new ProductReview();
    review.productId = product.id;
    review.reviewerName = "Reviewer";
    review.reviewerEmail = "reviewer@example.com";
    review.body = "Solid product.";
    review.rating = 5;
    review.status = status;
    await review.save();
    return review;
}

test.group("/api/v1/admin/reviews", (group) => {
    group.each.setup(() => resetState());

    test("unauthenticated GET returns 401", async ({ client }) => {
        const res = await client.get("/api/v1/admin/reviews");
        res.assertStatus(401);
    });

    test("non-admin GET returns 403", async ({ client }) => {
        const customer = await createCustomerUser();
        const res = await client.get("/api/v1/admin/reviews").withGuard("api").loginAs(customer);
        res.assertStatus(403);
    });

    test("admin list resolves the transformer collection into a spec-valid envelope", async ({ client, assert }) => {
        const admin = await createAdmin();
        await seedReview("pending");
        await seedReview("approved");
        const res = await client.get("/api/v1/admin/reviews").withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body() as { data: unknown[]; meta: { total: number } };
        assert.isArray(body.data);
        assert.lengthOf(body.data, 2);
    });

    test("status filter via filter[] returns 200 and narrows", async ({ client, assert }) => {
        const admin = await createAdmin();
        await seedReview("pending");
        await seedReview("approved");
        const res = await client
            .get("/api/v1/admin/reviews")
            .qs({ "filter[]": "status:eq:pending" })
            .withGuard("api")
            .loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.lengthOf((res.body() as { data: unknown[] }).data, 1);
    });

    test("each listed review carries its product's names, slugs and thumbnail", async ({ client, assert }) => {
        const admin = await createAdmin();
        const review = await seedReview("pending");
        for (const [locale, name, slug] of [
            ["fa", "گوشی نمونه", "گوشی-نمونه"],
            ["en", "Sample phone", "sample-phone"],
        ] as const) {
            await ProductTranslation.create({
                productId: review.productId,
                locale,
                name,
                slug,
                description: "",
                shortDescription: "",
                purchaseNote: null,
                externalButtonText: null,
            });
        }
        const res = await client.get("/api/v1/admin/reviews").withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const [row] = (
            res.body() as { data: Array<{ product: { id: number; translations: unknown[]; image_url: string | null } }> }
        ).data;
        assert.equal(row.product.id, Number(review.productId));
        assert.sameDeepMembers(row.product.translations, [
            { locale: "en", name: "Sample phone", slug: "sample-phone" },
            { locale: "fa", name: "گوشی نمونه", slug: "گوشی-نمونه" },
        ]);
        assert.isNull(row.product.image_url);
    });

    test("a page of 20 reviews reads its products in one statement and stays small", async ({ client, assert }) => {
        const admin = await createAdmin();
        const product = new Product();
        product.type = "simple";
        product.status = "publish";
        product.catalogVisibility = "visible";
        await product.save();
        for (let i = 0; i < 20; i += 1) await seedReview("approved", i % 2 === 0 ? product : undefined);
        await client.get("/api/v1/admin/reviews").withGuard("api").loginAs(admin);

        const bearer = (await User.accessTokens.create(admin)).value!.release();
        const { result, statements } = await recordStatements(() =>
            client
                .get("/api/v1/admin/reviews")
                .qs({ limit: 20 })
                .header("Authorization", `Bearer ${bearer}`)
                .header("X-Raayti-Tenant", TEST_TENANT_SLUG),
        );
        result.assertStatus(200);
        const productReads = requestStatements(statements).filter((sql) => /from "?products"? p/i.test(sql));
        assert.lengthOf(productReads, 1);
        /** Measured at integration: the five fixed statements plus three of its own, 8.4 KB. */
        const request = requestStatements(statements);
        assert.isAtMost(request.length - fixedStatementCount(request), 3);
        assert.isAtMost(payloadBytes(result.body()), 10 * 1024);
    });
});

test.group("GET /api/v1/admin/reviews/counts", (group) => {
    group.each.setup(() => resetState());

    test("unauthenticated GET returns 401", async ({ client }) => {
        (await client.get("/api/v1/admin/reviews/counts")).assertStatus(401);
    });

    test("non-admin GET returns 403", async ({ client }) => {
        const customer = await createCustomerUser();
        (await client.get("/api/v1/admin/reviews/counts").withGuard("api").loginAs(customer)).assertStatus(403);
    });

    test("counts every status, and All leaves out the trash", async ({ client, assert }) => {
        const admin = await createAdmin();
        await seedReview("pending");
        await seedReview("pending");
        await seedReview("approved");
        await seedReview("spam");
        await seedReview("trash");
        const res = await client.get("/api/v1/admin/reviews/counts").withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(res.body().data, { any: 4, pending: 2, approved: 1, spam: 1, trash: 1 });
    });

    test("the counts stay within their statement budget", async ({ client, assert }) => {
        const admin = await createAdmin();
        await seedReview("pending");
        await seedReview("approved");
        const bearer = (await User.accessTokens.create(admin)).value!.release();
        const get = () =>
            client
                .get("/api/v1/admin/reviews/counts")
                .header("Authorization", `Bearer ${bearer}`)
                .header("X-Raayti-Tenant", TEST_TENANT_SLUG);
        await get();

        const { result, statements } = await recordStatements(get);
        result.assertStatus(200);
        /** Measured at integration: one statement of its own (a grouped count) after the five fixed ones. */
        const request = requestStatements(statements);
        assert.isAtMost(request.length - fixedStatementCount(request), 1);
    });
});
