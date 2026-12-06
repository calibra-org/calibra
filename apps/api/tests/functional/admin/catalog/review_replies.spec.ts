import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import AdminAuditLog from "#models/admin_audit_log";
import Product from "#models/product";
import ProductReview from "#models/product_review";
import { makeUser } from "#tests/helpers/members";

async function createUser(role: "owner" | "customer", email = `${role}@replies.test`) {
    return makeUser({ email, passwordHash: "Passw0rd1!", role, locale: "fa" });
}

async function resetState() {
    await db.rawQuery(`TRUNCATE TABLE "product_reviews" RESTART IDENTITY CASCADE`);
    await db.rawQuery(`TRUNCATE TABLE "products" RESTART IDENTITY CASCADE`);
    await db.rawQuery(`TRUNCATE TABLE "users", "admin_audit_log" RESTART IDENTITY CASCADE`);
    await cache.clear();
}

async function seedReview(status: "pending" | "approved" = "approved") {
    const product = new Product();
    product.type = "simple";
    product.status = "publish";
    product.catalogVisibility = "visible";
    await product.save();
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

const url = (id: bigint | number) => `/api/v1/admin/reviews/${id}/reply`;

test.group("/api/v1/admin/reviews/:id/reply", (group) => {
    group.each.setup(() => resetState());

    test("requires authentication", async ({ client }) => {
        const review = await seedReview();
        const res = await client.post(url(review.id)).json({ body: "Thanks!" });
        res.assertStatus(401);
    });

    test("is forbidden for non-admins", async ({ client }) => {
        const review = await seedReview();
        const shopper = await createUser("customer");
        const res = await client.post(url(review.id)).withGuard("api").loginAs(shopper).json({ body: "Thanks!" });
        res.assertStatus(403);
    });

    test("POST writes the reply with its author and timestamp", async ({ client, assert }) => {
        const review = await seedReview();
        const admin = await createUser("owner");
        const res = await client
            .post(url(review.id))
            .withGuard("api")
            .loginAs(admin)
            .json({ body: "  Thanks for the review!  " });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const reply = res.body().data.reply;
        assert.equal(reply.body, "Thanks for the review!");
        assert.equal(reply.author_user_id, Number(admin.id));
        assert.isString(reply.replied_at);
        assert.isNotNull(await AdminAuditLog.query().where("action", "review.reply.created").first());
    });

    test("saving the same text again is a no-op", async ({ client, assert }) => {
        const review = await seedReview();
        const admin = await createUser("owner");
        const first = await client.post(url(review.id)).withGuard("api").loginAs(admin).json({ body: "Thanks!" });
        const second = await client.post(url(review.id)).withGuard("api").loginAs(admin).json({ body: "Thanks!" });
        second.assertStatus(200);
        assert.equal(second.body().data.reply.replied_at, first.body().data.reply.replied_at);
        const audits = await AdminAuditLog.query().whereIn("action", ["review.reply.created", "review.reply.updated"]);
        assert.lengthOf(audits, 1);
    });

    test("PATCH edits an existing reply and 404s without one", async ({ client, assert }) => {
        const review = await seedReview();
        const admin = await createUser("owner");
        const missing = await client.patch(url(review.id)).withGuard("api").loginAs(admin).json({ body: "Edited" });
        missing.assertStatus(404);

        await client.post(url(review.id)).withGuard("api").loginAs(admin).json({ body: "First" });
        const res = await client.patch(url(review.id)).withGuard("api").loginAs(admin).json({ body: "Edited" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.reply.body, "Edited");
    });

    test("rejects an empty reply", async ({ client }) => {
        const review = await seedReview();
        const admin = await createUser("owner");
        const res = await client.post(url(review.id)).withGuard("api").loginAs(admin).json({ body: "   " });
        res.assertStatus(422);
    });

    test("DELETE removes the reply and is idempotent", async ({ client, assert }) => {
        const review = await seedReview();
        const admin = await createUser("owner");
        await client.post(url(review.id)).withGuard("api").loginAs(admin).json({ body: "Thanks!" });
        const res = await client.delete(url(review.id)).withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isNull(res.body().data.reply);
        const again = await client.delete(url(review.id)).withGuard("api").loginAs(admin);
        again.assertStatus(200);
    });

    test("404s for an unknown review", async ({ client }) => {
        const admin = await createUser("owner");
        const res = await client.post(url(999999)).withGuard("api").loginAs(admin).json({ body: "Thanks!" });
        res.assertStatus(404);
    });

    test("the admin list and the public product reviews carry the reply", async ({ client, assert }) => {
        const review = await seedReview("approved");
        const admin = await createUser("owner");
        await client.post(url(review.id)).withGuard("api").loginAs(admin).json({ body: "Thanks!" });

        const list = await client.get("/api/v1/admin/reviews").withGuard("api").loginAs(admin);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.equal(list.body().data[0].reply.body, "Thanks!");

        const pub = await client.get(`/api/v1/products/${review.productId}/reviews`);
        pub.assertStatus(200);
        pub.assertAgainstApiSpec();
        assert.equal(pub.body().data[0].reply.body, "Thanks!");
        assert.notProperty(pub.body().data[0].reply, "author_user_id");
    });
});
