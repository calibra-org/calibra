import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import type Customer from "#models/customer";
import ProductReview from "#models/product_review";
import ProductReviewVote from "#models/product_review_vote";
import { bootstrapRoles } from "#services/db_roles";
import env from "#start/env";
import { createShopper, resetAccountArea } from "#tests/helpers/account";
import { createTaxableProduct } from "#tests/helpers/cart";

async function reviewOn(
    productId: number | bigint,
    opts: { status?: string; customer?: Customer; createdAt?: DateTime } = {},
): Promise<ProductReview> {
    return ProductReview.create({
        productId,
        customerId: opts.customer?.id ?? null,
        reviewerName: "Reza",
        reviewerEmail: "reza@example.com",
        body: "Works well, battery lasts all day.",
        rating: 4,
        status: opts.status ?? "approved",
        verified: false,
        ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
    });
}

const votePath = (productId: number | bigint, reviewId: number | bigint) =>
    `/api/v1/products/${productId}/reviews/${reviewId}/vote`;

test.group("Catalog / review votes", (group) => {
    group.each.setup(async () => {
        await resetAccountArea();
    });

    test("a guest cannot vote (401) and nothing is written", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const review = await reviewOn(product.id);
        const put = await client.put(votePath(product.id, review.id)).json({ value: 1 });
        put.assertStatus(401);
        const del = await client.delete(votePath(product.id, review.id));
        del.assertStatus(401);
        assert.equal((await ProductReviewVote.query()).length, 0);
        await review.refresh();
        assert.equal(review.likesCount, 0);
    });

    test("helpful vote counts once and returns my_vote", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const review = await reviewOn(product.id);
        const { user, customer } = await createShopper();
        const response = await client.put(votePath(product.id, review.id)).json({ value: 1 }).loginAs(user);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(response.body().data.id, Number(review.id));
        assert.equal(response.body().data.likes_count, 1);
        assert.equal(response.body().data.dislikes_count, 0);
        assert.equal(response.body().data.my_vote, 1);
        const rows = await ProductReviewVote.query().where("review_id", Number(review.id));
        assert.lengthOf(rows, 1);
        assert.equal(Number(rows[0].customerId), Number(customer.id));
        assert.equal(rows[0].value, 1);
    });

    test("the same vote again is a no-op: no row, counter or timestamp changes", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const review = await reviewOn(product.id);
        const { user } = await createShopper();
        await client.put(votePath(product.id, review.id)).json({ value: -1 }).loginAs(user);
        const before = await ProductReviewVote.query().where("review_id", Number(review.id)).firstOrFail();
        await review.refresh();
        const reviewUpdatedAt = review.updatedAt?.toISO();

        const again = await client.put(votePath(product.id, review.id)).json({ value: -1 }).loginAs(user);
        again.assertStatus(200);
        again.assertAgainstApiSpec();
        assert.equal(again.body().data.dislikes_count, 1);
        assert.equal(again.body().data.my_vote, -1);

        const after = await ProductReviewVote.query().where("review_id", Number(review.id));
        assert.lengthOf(after, 1);
        assert.equal(after[0].updatedAt.toISO(), before.updatedAt.toISO());
        await review.refresh();
        assert.equal(review.dislikesCount, 1);
        assert.equal(review.updatedAt?.toISO(), reviewUpdatedAt, "a vote never bumps the review's own updated_at");
    });

    test("switching moves the vote from one counter to the other", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const review = await reviewOn(product.id);
        const { user } = await createShopper();
        await client.put(votePath(product.id, review.id)).json({ value: 1 }).loginAs(user);
        const response = await client.put(votePath(product.id, review.id)).json({ value: -1 }).loginAs(user);
        response.assertStatus(200);
        assert.equal(response.body().data.likes_count, 0);
        assert.equal(response.body().data.dislikes_count, 1);
        assert.equal(response.body().data.my_vote, -1);
        assert.lengthOf(await ProductReviewVote.query().where("review_id", Number(review.id)), 1);
    });

    test("clearing removes the vote; clearing again is a no-op", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const review = await reviewOn(product.id);
        const { user } = await createShopper();
        await client.put(votePath(product.id, review.id)).json({ value: 1 }).loginAs(user);
        const cleared = await client.delete(votePath(product.id, review.id)).loginAs(user);
        cleared.assertStatus(200);
        cleared.assertAgainstApiSpec();
        assert.equal(cleared.body().data.likes_count, 0);
        assert.isNull(cleared.body().data.my_vote);
        assert.lengthOf(await ProductReviewVote.query(), 0);

        const again = await client.delete(votePath(product.id, review.id)).loginAs(user);
        again.assertStatus(200);
        assert.equal(again.body().data.likes_count, 0);
        assert.equal(again.body().data.dislikes_count, 0);
    });

    test("counts add up across shoppers and always equal the vote rows", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const review = await reviewOn(product.id);
        const shoppers = await Promise.all([createShopper(), createShopper(), createShopper()]);
        await client.put(votePath(product.id, review.id)).json({ value: 1 }).loginAs(shoppers[0].user);
        await client.put(votePath(product.id, review.id)).json({ value: 1 }).loginAs(shoppers[1].user);
        await client.put(votePath(product.id, review.id)).json({ value: -1 }).loginAs(shoppers[2].user);
        await client.put(votePath(product.id, review.id)).json({ value: -1 }).loginAs(shoppers[1].user);
        await client.delete(votePath(product.id, review.id)).loginAs(shoppers[2].user);

        await review.refresh();
        const rows = await ProductReviewVote.query().where("review_id", Number(review.id));
        assert.equal(review.likesCount, rows.filter((r) => r.value === 1).length);
        assert.equal(review.dislikesCount, rows.filter((r) => r.value === -1).length);
        assert.equal(review.likesCount, 1);
        assert.equal(review.dislikesCount, 1);
    });

    test("voting on your own review is refused (403)", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const { user, customer } = await createShopper();
        const review = await reviewOn(product.id, { customer });
        const response = await client.put(votePath(product.id, review.id)).json({ value: 1 }).loginAs(user);
        response.assertStatus(403);
        assert.equal(response.body().errors[0].code, "E_REVIEW_VOTE_OWN");
        assert.lengthOf(await ProductReviewVote.query(), 0);
    });

    test("unapproved reviews and reviews of another product are 404", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const other = await createTaxableProduct({ regularPrice: 1_000_000 });
        const pending = await reviewOn(product.id, { status: "pending" });
        const spam = await reviewOn(product.id, { status: "spam" });
        const approved = await reviewOn(product.id);
        const { user } = await createShopper();
        for (const path of [
            votePath(product.id, pending.id),
            votePath(product.id, spam.id),
            votePath(other.id, approved.id),
            votePath(product.id, 999_999),
        ]) {
            const response = await client.put(path).json({ value: 1 }).loginAs(user);
            response.assertStatus(404);
            assert.equal(response.body().errors[0].code, "E_REVIEW_NOT_FOUND");
        }
        assert.lengthOf(await ProductReviewVote.query(), 0);
    });

    test("only 1 and -1 are votes (422)", async ({ client }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const review = await reviewOn(product.id);
        const { user } = await createShopper();
        for (const value of [0, 2, "1", null]) {
            const response = await client.put(votePath(product.id, review.id)).json({ value }).loginAs(user);
            response.assertStatus(422);
        }
    });

    test("the list carries the viewer's own vote; guests see null", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const voted = await reviewOn(product.id);
        const untouched = await reviewOn(product.id);
        const { user } = await createShopper();
        const { user: someoneElse } = await createShopper();
        await client.put(votePath(product.id, voted.id)).json({ value: -1 }).loginAs(user);
        await client.put(votePath(product.id, untouched.id)).json({ value: 1 }).loginAs(someoneElse);

        const mine = await client.get(`/api/v1/products/${product.id}/reviews`).loginAs(user);
        mine.assertStatus(200);
        mine.assertAgainstApiSpec();
        const byId = new Map<number, { my_vote: number | null; likes_count: number }>(
            mine.body().data.map((r: { id: number; my_vote: number | null; likes_count: number }) => [r.id, r]),
        );
        assert.equal(byId.get(Number(voted.id))?.my_vote, -1);
        assert.isNull(byId.get(Number(untouched.id))?.my_vote);
        assert.equal(byId.get(Number(untouched.id))?.likes_count, 1);

        const guest = await client.get(`/api/v1/products/${product.id}/reviews`);
        guest.assertStatus(200);
        for (const row of guest.body().data) assert.isNull(row.my_vote);
    });

    test("sort=helpful orders by helpful votes, then fewer unhelpful, then newest", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const now = DateTime.utc();
        const oldPopular = await reviewOn(product.id, { createdAt: now.minus({ days: 9 }) });
        const newest = await reviewOn(product.id, { createdAt: now });
        const disliked = await reviewOn(product.id, { createdAt: now.minus({ days: 1 }) });
        const shoppers = await Promise.all([createShopper(), createShopper()]);
        for (const { user } of shoppers) {
            await client.put(votePath(product.id, oldPopular.id)).json({ value: 1 }).loginAs(user);
        }
        await client.put(votePath(product.id, disliked.id)).json({ value: -1 }).loginAs(shoppers[0].user);

        const helpful = await client.get(`/api/v1/products/${product.id}/reviews`).qs({ sort: "helpful" });
        helpful.assertStatus(200);
        helpful.assertAgainstApiSpec();
        assert.deepEqual(
            helpful.body().data.map((r: { id: number }) => r.id),
            [Number(oldPopular.id), Number(newest.id), Number(disliked.id)],
        );

        const byDate = await client.get(`/api/v1/products/${product.id}/reviews`);
        assert.deepEqual(
            byDate.body().data.map((r: { id: number }) => r.id),
            [Number(newest.id), Number(disliked.id), Number(oldPopular.id)],
        );

        const bad = await client.get(`/api/v1/products/${product.id}/reviews`).qs({ sort: "random" });
        bad.assertStatus(422);
    });

    test("deleting a review removes its votes", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const review = await reviewOn(product.id);
        const { user } = await createShopper();
        await client.put(votePath(product.id, review.id)).json({ value: 1 }).loginAs(user);
        await review.delete();
        assert.lengthOf(await ProductReviewVote.query(), 0);
    });
});

/**
 * Row isolation for `product_review_votes` on the runtime role `calibra_app` (NOBYPASSRLS): the
 * functional suite above runs as the superuser, so only a dedicated app-role connection can show the
 * FORCE RLS policy hides one shop's votes from another and refuses a vote stamped for another shop.
 */
const APP_CONNECTION = "review_votes_app";
const TENANT_A = 900_051;
const TENANT_B = 900_052;

async function seedShop(
    su: ReturnType<typeof db.connection>,
    tenantId: number,
    slug: string,
    now: string,
): Promise<{ reviewId: number; customerId: number }> {
    const plan = await su.from("plans").where("key", "starter").firstOrFail();
    await su
        .table("tenants")
        .insert({
            id: tenantId,
            slug,
            name: slug,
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
    const [product] = (await su
        .table("products")
        .insert({ tenant_id: tenantId, created_at: now, updated_at: now })
        .returning("id")) as Array<{ id: number | string }>;
    const [review] = (await su
        .table("product_reviews")
        .insert({
            tenant_id: tenantId,
            product_id: Number(product.id),
            reviewer_name: "R",
            reviewer_email: "r@example.com",
            body: "Isolation review body",
            rating: 5,
            status: "approved",
            created_at: now,
            updated_at: now,
        })
        .returning("id")) as Array<{ id: number | string }>;
    const [customer] = (await su
        .table("customers")
        .insert({ tenant_id: tenantId, first_name: "C", last_name: slug, created_at: now, updated_at: now })
        .returning("id")) as Array<{ id: number | string }>;
    return { reviewId: Number(review.id), customerId: Number(customer.id) };
}

test.group("Catalog / review votes tenant isolation (calibra_app)", (group) => {
    let shopA: { reviewId: number; customerId: number };
    let shopB: { reviewId: number; customerId: number };

    group.setup(async () => {
        const su = db.connection();
        await bootstrapRoles(su, {
            appUser: "calibra_app",
            appPassword: "calibra_app",
            adminUser: "calibra_admin",
            adminPassword: "calibra_admin",
        });
        const now = DateTime.utc().toSQL()!;
        await su
            .table("plans")
            .insert({ key: "starter", name: "Starter", db_tier: "shared", is_default: true, created_at: now, updated_at: now })
            .onConflict("key")
            .ignore();
        shopA = await seedShop(su, TENANT_A, "votes-a", now);
        shopB = await seedShop(su, TENANT_B, "votes-b", now);
        await su.table("product_review_votes").insert([
            { tenant_id: TENANT_A, review_id: shopA.reviewId, customer_id: shopA.customerId, value: 1 },
            { tenant_id: TENANT_B, review_id: shopB.reviewId, customer_id: shopB.customerId, value: -1 },
        ]);

        db.manager.add(APP_CONNECTION, {
            client: "pg",
            connection: {
                host: env.get("DB_HOST"),
                port: env.get("DB_PORT"),
                user: "calibra_app",
                password: "calibra_app",
                database: env.get("DB_DATABASE"),
            },
        });

        return async () => {
            await db.manager.close(APP_CONNECTION, true);
            const cleanup = db.connection();
            for (const table of ["product_review_votes", "product_reviews", "customers", "products"]) {
                await cleanup.from(table).whereIn("tenant_id", [TENANT_A, TENANT_B]).delete();
            }
            await cleanup.from("tenants").whereIn("id", [TENANT_A, TENANT_B]).delete();
        };
    });

    test("each shop sees only its own votes", async ({ assert }) => {
        const app = db.connection(APP_CONNECTION);
        const votesFor = (tenantId: number) =>
            app.transaction(async (trx) => {
                await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
                const res = await trx.rawQuery("SELECT review_id, value FROM product_review_votes");
                return res.rows as Array<{ review_id: string | number; value: number }>;
            });
        const a = await votesFor(TENANT_A);
        const b = await votesFor(TENANT_B);
        assert.deepEqual(
            a.map((r) => [Number(r.review_id), r.value]),
            [[shopA.reviewId, 1]],
        );
        assert.deepEqual(
            b.map((r) => [Number(r.review_id), r.value]),
            [[shopB.reviewId, -1]],
        );
    });

    test("a vote stamped for another shop is refused", async ({ assert }) => {
        const app = db.connection(APP_CONNECTION);
        let refused = false;
        try {
            await app.transaction(async (trx) => {
                await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(TENANT_A)]);
                await trx
                    .table("product_review_votes")
                    .insert({ tenant_id: TENANT_B, review_id: shopB.reviewId, customer_id: shopB.customerId, value: 1 });
            });
        } catch {
            refused = true;
        }
        assert.isTrue(refused);
    });
});
