import { test } from "@japa/runner";

import { OrderStatus } from "#enums/order_status";
import OrderLineItem from "#models/order_line_item";
import Product from "#models/product";
import ProductReview from "#models/product_review";
import { createShopper, orderFor, resetAccountArea } from "#tests/helpers/account";
import { createTaxableProduct } from "#tests/helpers/cart";

async function productOf(orderId: number | bigint): Promise<number> {
    const line = await OrderLineItem.query().where("order_id", Number(orderId)).firstOrFail();
    return Number(line.productId);
}

test.group("Account / my reviews", (group) => {
    group.each.setup(async () => {
        await resetAccountArea();
    });

    test("awaiting lists delivered, unreviewed products only — once each", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const delivered = await orderFor(customer, { status: OrderStatus.Completed });
        const reviewed = await orderFor(customer, { status: OrderStatus.Completed });
        await orderFor(customer, { status: OrderStatus.Processing });
        const deliveredProduct = await productOf(delivered.id);
        const reviewedProduct = await productOf(reviewed.id);
        await ProductReview.create({
            productId: reviewedProduct,
            customerId: customer.id,
            reviewerName: "Sara",
            reviewerEmail: "",
            body: "Already reviewed this one",
            rating: 4,
            status: "approved",
            verified: true,
        });

        const response = await client.get("/api/v1/account/reviews/awaiting").loginAs(user);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data as Array<{ product: { id: number; name: string }; order_id: number }>;
        assert.deepEqual(
            data.map((row) => row.product.id),
            [deliveredProduct],
        );
        assert.equal(data[0].order_id, Number(delivered.id));
        assert.isString(data[0].product.name);
    });

    test("a review of a delivered product lands pending + verified, with pros/cons; a second one is a 409", async ({
        client,
        assert,
    }) => {
        const { user, customer } = await createShopper();
        const order = await orderFor(customer, { status: OrderStatus.Completed });
        const productId = await productOf(order.id);
        const response = await client
            .post("/api/v1/account/reviews")
            .loginAs(user)
            .json({
                product_id: productId,
                rating: 5,
                title: "Great",
                body: "Works exactly as described, fast delivery.",
                pros: ["Battery", "Build quality"],
                cons: ["Price"],
                recommended: true,
            });
        response.assertStatus(201);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.equal(data.status, "pending");
        assert.isTrue(data.editable);
        assert.isTrue(data.verified);
        assert.deepEqual(data.pros, ["Battery", "Build quality"]);
        assert.equal(data.product.id, productId);

        const row = await ProductReview.findOrFail(data.id);
        assert.equal(Number(row.customerId), Number(customer.id));
        assert.equal(row.reviewerName, "Sara Karimi");

        const duplicate = await client
            .post("/api/v1/account/reviews")
            .loginAs(user)
            .json({ product_id: productId, rating: 3, body: "Writing it a second time." });
        duplicate.assertStatus(409);
        assert.equal(duplicate.body().errors[0].code, "E_REVIEW_DUPLICATE");
    });

    test("a review of a product never received is accepted but not verified; closed products refuse", async ({
        client,
        assert,
    }) => {
        const { user } = await createShopper();
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        const response = await client
            .post("/api/v1/account/reviews")
            .loginAs(user)
            .json({ product_id: Number(product.id), rating: 4, body: "Saw it at a friend's place." });
        response.assertStatus(201);
        assert.isFalse(response.body().data.verified);

        const closed = await createTaxableProduct({ regularPrice: 500_000 });
        await Product.query().where("id", Number(closed.id)).update({ reviewsAllowed: false });
        const refused = await client
            .post("/api/v1/account/reviews")
            .loginAs(user)
            .json({ product_id: Number(closed.id), rating: 4, body: "This should be refused." });
        refused.assertStatus(403);
        assert.equal(refused.body().errors[0].code, "E_REVIEWS_DISABLED");
    });

    test("pending reviews can be edited and deleted; moderated ones are frozen", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        const created = await client
            .post("/api/v1/account/reviews")
            .loginAs(user)
            .json({ product_id: Number(product.id), rating: 2, body: "First impressions only." });
        const id = created.body().data.id;

        const edit = await client
            .patch(`/api/v1/account/reviews/${id}`)
            .loginAs(user)
            .json({ rating: 4, cons: ["Heavy"] });
        edit.assertStatus(200);
        edit.assertAgainstApiSpec();
        assert.equal(edit.body().data.rating, 4);
        assert.deepEqual(edit.body().data.cons, ["Heavy"]);

        await ProductReview.query().where("id", id).update({ status: "approved" });
        const frozen = await client.patch(`/api/v1/account/reviews/${id}`).loginAs(user).json({ rating: 1 });
        frozen.assertStatus(422);
        assert.equal(frozen.body().errors[0].code, "E_REVIEW_NOT_EDITABLE");
        (await client.delete(`/api/v1/account/reviews/${id}`).loginAs(user)).assertStatus(422);

        const other = await createTaxableProduct({ regularPrice: 500_000 });
        const second = await client
            .post("/api/v1/account/reviews")
            .loginAs(user)
            .json({ product_id: Number(other.id), rating: 3, body: "Will delete this one." });
        const remove = await client.delete(`/api/v1/account/reviews/${second.body().data.id}`).loginAs(user);
        remove.assertStatus(204);
        assert.isNull(await ProductReview.find(second.body().data.id));
        assert.equal(Number((await ProductReview.findOrFail(id)).customerId), Number(customer.id));
    });

    test("list filters by tab; spam/trash read as rejected; another shopper can't touch them", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const products = [];
        for (let i = 0; i < 3; i += 1) products.push(await createTaxableProduct({ regularPrice: 500_000 }));
        const statuses = ["pending", "approved", "spam"];
        for (const [index, product] of products.entries()) {
            await ProductReview.create({
                productId: product.id,
                customerId: customer.id,
                reviewerName: "Sara",
                reviewerEmail: "",
                body: "Review body long enough",
                rating: 3,
                status: statuses[index],
                verified: false,
            });
        }
        const all = await client.get("/api/v1/account/reviews").loginAs(user);
        all.assertStatus(200);
        all.assertAgainstApiSpec();
        assert.lengthOf(all.body().data, 3);

        const rejected = await client.get("/api/v1/account/reviews?tab=rejected").loginAs(user);
        assert.lengthOf(rejected.body().data, 1);
        assert.equal(rejected.body().data[0].status, "rejected");
        assert.isFalse(rejected.body().data[0].editable);

        const stranger = await createShopper();
        const strangerList = await client.get("/api/v1/account/reviews").loginAs(stranger.user);
        assert.lengthOf(strangerList.body().data, 0);
        const pendingId = all.body().data.find((r: { status: string }) => r.status === "pending").id;
        (await client.patch(`/api/v1/account/reviews/${pendingId}`).loginAs(stranger.user).json({ rating: 1 })).assertStatus(404);
    });

    test("anonymous → 401", async ({ client }) => {
        (await client.get("/api/v1/account/reviews")).assertStatus(401);
        (await client.get("/api/v1/account/reviews/awaiting")).assertStatus(401);
    });
});
