import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import Order from "#models/order";
import { visitorHash } from "#services/audience/visit_ingest";
import { signedBeacon } from "#tests/helpers/audience";
import { createTaxableProduct } from "#tests/helpers/cart";
import { makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";
import { createShopper } from "#tests/helpers/shopper";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const ENDPOINT = "/api/v1/storefront/visits";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

function visit(overrides: Record<string, unknown> = {}) {
    return {
        visitor_id: "visitorAAAAAAAAAAAAAAA",
        path: "/",
        source: "direct",
        device: "mobile",
        os: "android",
        browser: "chrome",
        screen_width: 412,
        language: "fa-IR,fa;q=0.9",
        user_agent: ANDROID,
        ...overrides,
    };
}

async function clearAnalytics() {
    await db.connection("postgres_admin").from("analytics_sessions").delete();
    await db.connection("postgres_admin").from("analytics_daily").delete();
}

const sessions = () => db.connection("postgres_admin").from("analytics_sessions").orderBy("id");
const events = () => db.connection("postgres_admin").from("analytics_events").orderBy("id");

test.group("POST /api/v1/storefront/visits — ingestion", (group) => {
    group.each.setup(clearAnalytics);

    test("records a pageview as a new session with the classified dimensions", async ({ client, assert }) => {
        const response = await signedBeacon(
            client.post(ENDPOINT),
            visit({ path: "/en/product/gooshi?utm_source=x&token=secret#top", source: "social", source_name: "instagram" }),
        );
        response.assertStatus(204);

        const [session] = await sessions();
        assert.equal(Number(session.tenant_id), TEST_TENANT_ID);
        assert.equal(session.landing_path, "/product/gooshi");
        assert.equal(session.device, "mobile");
        assert.equal(session.os, "android");
        assert.equal(session.browser, "chrome");
        assert.equal(session.screen, "xs");
        assert.equal(session.language, "fa");
        assert.equal(session.source, "social");
        assert.equal(session.source_name, "instagram");
        assert.isTrue(session.is_new_visitor);
        assert.isNull(session.customer_id);
        assert.equal(session.pageviews, 1);

        const stored = JSON.stringify(session);
        assert.notInclude(stored, "visitorAAAAAAAAAAAAAAA", "the raw visitor id is never stored");
        assert.notInclude(stored, "Mozilla", "the raw user agent is never stored");
        assert.equal(session.visitor_hash, visitorHash(TEST_TENANT_ID, "visitorAAAAAAAAAAAAAAA"));

        const [event] = await events();
        assert.equal(event.path, "/product/gooshi");
        assert.equal(Number(event.session_id), Number(session.id));
    });

    test("rejects malformed payloads with 422", async ({ client }) => {
        for (const body of [
            visit({ visitor_id: "short" }),
            visit({ device: "phone" }),
            visit({ source: "facebook" }),
            visit({ source_name: "Has Spaces" }),
            visit({ os: undefined }),
            visit({ order_key: "bad key!" }),
        ]) {
            const response = await signedBeacon(client.post(ENDPOINT), body);
            response.assertStatus(422);
            response.assertAgainstApiSpec();
        }
    });

    test("drops bots and headless browsers silently", async ({ client, assert }) => {
        for (const ua of [
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/124.0 Safari/537.36",
            "python-requests/2.31.0",
            "curl/8.4.0",
        ]) {
            const response = await signedBeacon(client.post(ENDPOINT), visit({ user_agent: ua }));
            response.assertStatus(204);
        }
        assert.lengthOf(await sessions(), 0);
        assert.lengthOf(await events(), 0);
    });

    test("sessionizes: pageviews within 30 minutes extend the visit, a later one opens a returning visit", async ({
        client,
        assert,
    }) => {
        await signedBeacon(client.post(ENDPOINT), visit({ path: "/" }));
        await signedBeacon(client.post(ENDPOINT), visit({ path: "/category/phones", source: "search", source_name: "google" }));
        await signedBeacon(client.post(ENDPOINT), visit({ path: "/checkout" }));

        let rows = await sessions();
        assert.lengthOf(rows, 1);
        assert.equal(rows[0].pageviews, 3);
        assert.equal(rows[0].source, "direct", "a visit keeps its entry source");
        assert.isTrue(rows[0].reached_checkout);

        await db
            .connection("postgres_admin")
            .from("analytics_sessions")
            .update({
                started_at: db.raw("started_at - interval '31 minutes'"),
                last_seen_at: db.raw("last_seen_at - interval '31 minutes'"),
            });
        await signedBeacon(client.post(ENDPOINT), visit({ path: "/product/x", source: "marketplace", source_name: "torob" }));

        rows = await sessions();
        assert.lengthOf(rows, 2);
        assert.isFalse(rows[1].is_new_visitor, "the same cookie is a returning visitor");
        assert.equal(rows[1].source, "marketplace");
        assert.equal(rows[1].landing_path, "/product/x");
        assert.lengthOf(await events(), 4);

        await signedBeacon(client.post(ENDPOINT), visit({ visitor_id: "anotherBBBBBBBBBBBBBBBB" }));
        rows = await sessions();
        assert.lengthOf(rows, 3, "another browser is another visitor");
        assert.isTrue(rows[2].is_new_visitor);
    });

    test("links a signed-in shopper as a member", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const response = await signedBeacon(client.post(ENDPOINT), visit()).withGuard("api").loginAs(user);
        response.assertStatus(204);
        const [session] = await sessions();
        assert.equal(Number(session.customer_id), Number(customer.id));
    });

    test("links the order the checkout success page names (once)", async ({ client, assert }) => {
        await resetPhase05();
        const product = await createTaxableProduct({ regularPrice: 2_000_000 });
        const order = await makeDraftOrder({ productId: Number(product.id), quantity: 2, price: 2_000_000 });
        const key = "abcdef0123456789abcdef0123456789";
        await Order.query().where("id", Number(order.id)).update({ order_key: key });

        await signedBeacon(client.post(ENDPOINT), visit({ path: "/checkout" }));
        await signedBeacon(
            client.post(ENDPOINT),
            visit({ path: `/checkout/success?order_number=1&order_key=${key}`, order_key: key }),
        );
        await signedBeacon(
            client.post(ENDPOINT),
            visit({ visitor_id: "reloaderCCCCCCCCCCCCCCC", path: "/checkout/success", order_key: key }),
        );

        const rows = await sessions();
        assert.equal(Number(rows[0].order_id), Number(order.id));
        assert.equal(Number(rows[0].order_total), Number(order.grandTotal));
        assert.isNull(rows[1].order_id, "a reload in another visit never steals the order");
    });

    test("an order key on any other page is ignored, and unknown keys link nothing", async ({ client, assert }) => {
        await signedBeacon(client.post(ENDPOINT), visit({ path: "/account", order_key: "abcdef0123456789abcdef0123456789" }));
        await signedBeacon(
            client.post(ENDPOINT),
            visit({ path: "/checkout/success", order_key: "ffffffffffffffffffffffffffffffff" }),
        );
        const rows = await sessions();
        assert.isNull(rows[0].order_id);
    });
});

test.group("POST /api/v1/storefront/visits — only the storefront server (security review finding 5)", (group) => {
    group.each.setup(clearAnalytics);

    test("an unsigned or wrongly signed pageview is refused and writes nothing", async ({ client, assert }) => {
        (await client.post(ENDPOINT).json(visit())).assertStatus(401);
        (await signedBeacon(client.post(ENDPOINT), visit(), "another-secret-0123456789abcdef0123456")).assertStatus(401);
        assert.lengthOf(await sessions(), 0);
    });
});
