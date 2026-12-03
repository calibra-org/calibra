import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import Order from "#models/order";
import PaymentGateway from "#models/payment_gateway";
import { STAFF_ORDER_HEADER, STAFF_ORDER_SUBJECT } from "#services/recs/staff_device";
import { signRevalidateBody } from "#services/storefront_revalidate/signature";
import { BEACON_TEST_SECRET, signedBeacon } from "#tests/helpers/audience";
import { createTaxableProduct } from "#tests/helpers/cart";
import { iranRegionId, makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";
import { clearRecsFixtures, createShopProduct, ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const VISITS = "/api/v1/storefront/visits";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

function visit(overrides: Record<string, unknown> = {}) {
    return {
        visitor_id: "recsVisitorAAAAAAAAAAAA",
        path: "/",
        source: "direct",
        device: "mobile",
        os: "android",
        browser: "chrome",
        user_agent: ANDROID,
        ...overrides,
    };
}

async function lastEvent() {
    return db
        .connection("postgres_admin")
        .from("analytics_events")
        .where("tenant_id", TEST_TENANT_ID)
        .orderBy("id", "desc")
        .first();
}

async function slugOf(productId: number, locale: string): Promise<string> {
    const row = await db
        .connection("postgres_admin")
        .from("product_translations")
        .where({ product_id: productId, locale })
        .first();
    return String(row.slug);
}

test.group("Recs — product ids on pageviews (§5.3)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await clearRecsFixtures();
        await ensureOtherTenant();
    });

    test("/product/123 resolves to its product before digits collapse to :id", async ({ client, assert }) => {
        const id = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        (await signedBeacon(client.post(VISITS), visit({ path: `/product/${id}` }))).assertStatus(204);
        const event = await lastEvent();
        assert.equal(event.path, "/product/:id");
        assert.equal(Number(event.product_id), id);
    });

    test("a slug (Persian, English, /en) resolves; an all-digit slug beats the id it looks like", async ({ client, assert }) => {
        const id = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        const fa = await slugOf(id, "fa");
        await signedBeacon(client.post(VISITS), visit({ path: `/product/${encodeURIComponent(fa)}?utm_source=x` }));
        assert.equal(Number((await lastEvent()).product_id), id);
        await signedBeacon(client.post(VISITS), visit({ path: `/en/product/${await slugOf(id, "en")}/` }));
        assert.equal(Number((await lastEvent()).product_id), id);

        const digitSlug = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000, slug: String(id) });
        await signedBeacon(client.post(VISITS), visit({ path: `/product/${id}` }));
        assert.equal(Number((await lastEvent()).product_id), digitSlug, "the imported all-digit slug names its own product");
    });

    test("a reported product id must be this shop's; other pages carry none", async ({ client, assert }) => {
        const mine = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        const theirs = await createShopProduct(OTHER_TENANT_ID, { regularPrice: 100_000 });
        const response = await signedBeacon(client.post(VISITS), visit({ path: "/product/whatever", product_id: mine }));
        response.assertStatus(204);
        assert.equal(Number((await lastEvent()).product_id), mine);
        await signedBeacon(client.post(VISITS), visit({ path: `/product/${theirs}`, product_id: theirs }));
        assert.isNull((await lastEvent()).product_id, "another shop's product never lands on this shop's pageview");
        await signedBeacon(client.post(VISITS), visit({ path: "/category/phones" }));
        assert.isNull((await lastEvent()).product_id);
    });
});

test.group("Recs — staff orders (D21)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await clearRecsFixtures();
        await db.connection("postgres_admin").from("analytics_sessions").where("tenant_id", TEST_TENANT_ID).delete();
    });

    async function readyCart(client: any): Promise<string> {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const regionId = await iranRegionId();
        const gateway = await PaymentGateway.findByOrFail("code", "cod");
        const seeded = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
        const token = String(seeded.cookie("cart_token")!.value);
        await client
            .post("/api/v1/cart/customer")
            .cookie("cart_token", token)
            .json({ country: "IR", region_id: regionId, postcode: "1234567890" });
        await client
            .put("/api/v1/checkout")
            .cookie("cart_token", token)
            .json({
                billing_address: {
                    first_name: "S",
                    last_name: "T",
                    address_line_1: "Vali-Asr 1",
                    city: "Tehran",
                    country: "IR",
                    region_id: regionId,
                    postcode: "1234567890",
                    phone: "+989121234567",
                },
                payment_gateway_id: Number(gateway.id),
            });
        return token;
    }

    test("a submit signed by the storefront as a staff device is stamped placed_by_staff", async ({ client, assert }) => {
        const token = await readyCart(client);
        const header = signRevalidateBody(STAFF_ORDER_SUBJECT, BEACON_TEST_SECRET, Math.floor(Date.now() / 1000));
        const response = await client
            .post("/api/v1/checkout/submit")
            .cookie("cart_token", token)
            .header("Idempotency-Key", "recs-staff-1")
            .header(STAFF_ORDER_HEADER, header);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const order = await Order.findByOrFail("idempotency_key", "recs-staff-1");
        assert.isTrue(order.placedByStaff);
    });

    test("no header, a forged or a stale one: a normal order", async ({ client, assert }) => {
        const cases: Array<[string, string | null]> = [
            ["recs-staff-none", null],
            ["recs-staff-forged", signRevalidateBody(STAFF_ORDER_SUBJECT, "x".repeat(40), Math.floor(Date.now() / 1000))],
            [
                "recs-staff-stale",
                signRevalidateBody(STAFF_ORDER_SUBJECT, BEACON_TEST_SECRET, Math.floor(Date.now() / 1000) - 3_600),
            ],
            ["recs-staff-other", signRevalidateBody("something-else", BEACON_TEST_SECRET, Math.floor(Date.now() / 1000))],
        ];
        for (const [key, header] of cases) {
            const token = await readyCart(client);
            const request = client.post("/api/v1/checkout/submit").cookie("cart_token", token).header("Idempotency-Key", key);
            const response = await (header ? request.header(STAFF_ORDER_HEADER, header) : request);
            response.assertStatus(200);
            const order = await Order.findByOrFail("idempotency_key", key);
            assert.isFalse(order.placedByStaff, key);
        }
    });

    test("a staff order is never linked to a visit, so Audience never counts it", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        const real = await makeDraftOrder({ productId: Number(product.id), quantity: 1, price: 500_000 });
        const staff = await makeDraftOrder({ productId: Number(product.id), quantity: 1, price: 500_000 });
        await Order.query()
            .where("id", Number(real.id))
            .update({ order_key: "a".repeat(32) });
        await Order.query()
            .where("id", Number(staff.id))
            .update({ order_key: "b".repeat(32), placed_by_staff: true });

        await signedBeacon(
            client.post(VISITS),
            visit({ visitor_id: "realBuyerAAAAAAAAAAAAAA", path: "/checkout/success", order_key: "a".repeat(32) }),
        );
        await signedBeacon(
            client.post(VISITS),
            visit({ visitor_id: "staffBuyerAAAAAAAAAAAAA", path: "/checkout/success", order_key: "b".repeat(32) }),
        );
        const linked = (await db.connection("postgres_admin").from("analytics_sessions").whereNotNull("order_id")) as Array<{
            order_id: string;
        }>;
        assert.deepEqual(
            linked.map((row) => Number(row.order_id)),
            [Number(real.id)],
        );
    });
});
