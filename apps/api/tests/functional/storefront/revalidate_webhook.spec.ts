import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { storefrontConfig } from "#config/storefront";
import { CacheInvalidation } from "#services/cache_invalidation";
import { boundaryHits, sweepStorefrontBoundaries } from "#services/storefront_revalidate/boundaries";
import {
    drainStorefrontRevalidation,
    pendingStorefrontRevalidation,
    resetStorefrontRevalidation,
} from "#services/storefront_revalidate/notifier";
import { setRevalidateTransport } from "#services/storefront_revalidate/sender";
import { REVALIDATE_SIGNATURE_HEADER, verifyRevalidateSignature } from "#services/storefront_revalidate/signature";
import { runWithTenant } from "#services/tenant_context";
import { createDeal } from "#tests/helpers/deals";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

import { createAdmin, createCategory, createProduct } from "../catalog/helpers.js";

/**
 * API → storefront revalidation webhook (`#services/storefront_revalidate/*`): every committed public
 * write POSTs the affected storefront tags, namespaced by the shop's slug, signed with the shared
 * secret, coalesced per tenant; rolled-back writes and admin-only writes send nothing; a failed POST
 * is retried by `StorefrontRevalidateJob`. The transport is faked; the spec checks the wire.
 */

const SECRET = "revalidate-test-secret";
const OTHER_TENANT_ID = 100_095;
const OTHER_TENANT_SLUG = "revalidate-b";

interface Sent {
    url: string;
    headers: Record<string, string>;
    body: { id: string; tenant_slug: string; tags: string[] };
    raw: string;
}

const sent: Sent[] = [];
let statuses: number[] = [];

async function ensureOtherTenant(): Promise<void> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const plan = await admin.from("plans").where("key", "starter").firstOrFail();
    await admin
        .table("tenants")
        .insert({
            id: OTHER_TENANT_ID,
            slug: OTHER_TENANT_SLUG,
            name: "Revalidate B",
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
        .merge(["slug", "name", "template_key", "status"]);
}

async function inTenantTransaction(
    tenantId: number,
    work: () => Promise<void>,
    outcome: "commit" | "rollback" = "commit",
): Promise<void> {
    const trx = await db.transaction();
    await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
    await runWithTenant(BigInt(tenantId), trx, work);
    if (outcome === "commit") await trx.commit();
    else await trx.rollback();
}

/** Every tag sent so far, per shop. */
function tagsOf(slug: string): string[] {
    return sent.filter((s) => s.body.tenant_slug === slug).flatMap((s) => s.body.tags);
}

test.group("Storefront revalidation webhook", (group) => {
    const saved = { ...storefrontConfig.revalidate };

    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await ensureOtherTenant();
        sent.length = 0;
        statuses = [];
        storefrontConfig.revalidate.url = "http://web.internal:3000/internal/revalidate";
        storefrontConfig.revalidate.secret = SECRET;
        storefrontConfig.revalidate.coalesceMs = 60_000;
        resetStorefrontRevalidation();
        setRevalidateTransport(async (url, init) => {
            sent.push({ url, headers: init.headers, body: JSON.parse(init.body), raw: init.body });
            return { status: statuses.shift() ?? 204 };
        });
        return async () => {
            resetStorefrontRevalidation();
            setRevalidateTransport(null);
            Object.assign(storefrontConfig.revalidate, saved);
            await truncate();
        };
    });

    test("an admin product edit sends one signed POST with the shop's product tags after commit", async ({ client, assert }) => {
        const admin = await createAdmin();
        const product = await createProduct({ fa: { name: "الف" }, en: { name: "A" } });
        const response = await client.patch(`/api/v1/admin/products/${product.id}`).loginAs(admin).json({ featured: true });
        response.assertStatus(200);

        assert.deepEqual(pendingStorefrontRevalidation(), [String(TEST_TENANT_ID)], "queued for the committed write");
        assert.lengthOf(sent, 0, "nothing leaves before the coalescing window closes");
        await drainStorefrontRevalidation();

        assert.lengthOf(sent, 1);
        const [post] = sent;
        assert.equal(post!.url, "http://web.internal:3000/internal/revalidate");
        assert.equal(post!.body.tenant_slug, TEST_TENANT_SLUG);
        assert.match(post!.body.id, /^[0-9a-f-]{36}$/);
        assert.includeMembers(post!.body.tags, [
            `t:${TEST_TENANT_SLUG}:catalog`,
            `t:${TEST_TENANT_SLUG}:collections`,
            `t:${TEST_TENANT_SLUG}:product:${product.id}`,
        ]);
        for (const tag of post!.body.tags) assert.isTrue(tag.startsWith(`t:${TEST_TENANT_SLUG}:`), tag);
        assert.isTrue(
            verifyRevalidateSignature(
                post!.raw,
                post!.headers[REVALIDATE_SIGNATURE_HEADER],
                SECRET,
                Math.floor(Date.now() / 1000),
            ),
        );
        assert.equal(post!.headers["content-type"], "application/json");
    });

    test("a burst of writes for one shop coalesces into one POST; other shops get their own", async ({ assert }) => {
        await inTenantTransaction(TEST_TENANT_ID, async () => {
            await CacheInvalidation.productChanged(TEST_TENANT_ID, 11);
            await CacheInvalidation.productChanged(TEST_TENANT_ID, 12);
            await CacheInvalidation.collectionsChanged(TEST_TENANT_ID);
        });
        await inTenantTransaction(OTHER_TENANT_ID, async () => {
            await CacheInvalidation.productChanged(OTHER_TENANT_ID, 99);
        });
        await drainStorefrontRevalidation();

        assert.lengthOf(sent, 2);
        assert.sameMembers(tagsOf(TEST_TENANT_SLUG), [
            `t:${TEST_TENANT_SLUG}:catalog`,
            `t:${TEST_TENANT_SLUG}:collections`,
            `t:${TEST_TENANT_SLUG}:design`,
            /** Collections resolve inside content page bodies too. */
            `t:${TEST_TENANT_SLUG}:pagerefs`,
            /** …and inside blog post bodies. */
            `t:${TEST_TENANT_SLUG}:postrefs`,
            `t:${TEST_TENANT_SLUG}:product:11`,
            `t:${TEST_TENANT_SLUG}:product:12`,
        ]);
        assert.sameMembers(tagsOf(OTHER_TENANT_SLUG), [
            `t:${OTHER_TENANT_SLUG}:catalog`,
            `t:${OTHER_TENANT_SLUG}:collections`,
            `t:${OTHER_TENANT_SLUG}:product:99`,
        ]);
    });

    test("blog writes revalidate the post, the lists and, when it moves, the index", async ({ assert }) => {
        await inTenantTransaction(TEST_TENANT_ID, async () => {
            await CacheInvalidation.postPublished(TEST_TENANT_ID, 41, { livenessChanged: false, titleChanged: false });
        });
        await drainStorefrontRevalidation();
        assert.sameMembers(tagsOf(TEST_TENANT_SLUG), [
            `t:${TEST_TENANT_SLUG}:post:41`,
            `t:${TEST_TENANT_SLUG}:posts`,
            `t:${TEST_TENANT_SLUG}:sitemap`,
        ]);

        sent.length = 0;
        await inTenantTransaction(TEST_TENANT_ID, async () => {
            await CacheInvalidation.postTaxonomyChanged(TEST_TENANT_ID);
        });
        await drainStorefrontRevalidation();
        assert.sameMembers(tagsOf(TEST_TENANT_SLUG), [
            `t:${TEST_TENANT_SLUG}:posttax`,
            `t:${TEST_TENANT_SLUG}:posts`,
            `t:${TEST_TENANT_SLUG}:postindex`,
            `t:${TEST_TENANT_SLUG}:sitemap`,
            `t:${TEST_TENANT_SLUG}:design`,
            `t:${TEST_TENANT_SLUG}:pagerefs`,
            `t:${TEST_TENANT_SLUG}:postrefs`,
        ]);
    });

    test("a rolled-back write sends nothing", async ({ assert }) => {
        await inTenantTransaction(TEST_TENANT_ID, async () => CacheInvalidation.productChanged(TEST_TENANT_ID, 5), "rollback");
        await drainStorefrontRevalidation();
        assert.lengthOf(sent, 0);
    });

    test("admin-only writes never reach the storefront", async ({ assert }) => {
        await inTenantTransaction(TEST_TENANT_ID, async () => CacheInvalidation.customerChanged(TEST_TENANT_ID, 7));
        await drainStorefrontRevalidation();
        assert.lengthOf(sent, 0);
    });

    test("a control-plane change purges the whole shop with the bare tag", async ({ assert }) => {
        await CacheInvalidation.tenantChanged(TEST_TENANT_ID);
        await drainStorefrontRevalidation();
        assert.deepEqual(tagsOf(TEST_TENANT_SLUG), [`t:${TEST_TENANT_SLUG}`]);
    });

    test("renaming a category revalidates categories, taxonomy, catalog and design", async ({ client, assert }) => {
        const admin = await createAdmin();
        const category = await createCategory({ fa: { name: "قدیم" }, en: { name: "Old" } });
        (
            await client
                .patch(`/api/v1/admin/categories/${category.id}`)
                .json({ translations: [{ locale: "en", name: "New" }] })
                .loginAs(admin)
        ).assertStatus(200);
        await drainStorefrontRevalidation();
        assert.includeMembers(tagsOf(TEST_TENANT_SLUG), [
            `t:${TEST_TENANT_SLUG}:categories`,
            `t:${TEST_TENANT_SLUG}:taxonomy`,
            `t:${TEST_TENANT_SLUG}:catalog`,
            `t:${TEST_TENANT_SLUG}:design`,
        ]);
    });

    test("the merchandising settings revalidate the deals band and home collections", async ({ client, assert }) => {
        const admin = await createAdmin();
        (
            await client
                .patch("/api/v1/admin/settings/merchandising")
                .loginAs(admin)
                .json({ values: { deals_fallback: false } })
        ).assertStatus(200);
        await drainStorefrontRevalidation();
        assert.sameMembers(tagsOf(TEST_TENANT_SLUG), [`t:${TEST_TENANT_SLUG}:deals`, `t:${TEST_TENANT_SLUG}:collections`]);
    });

    test("a failed POST is retried by the job with the same id; a refused one is not", async ({ assert }) => {
        statuses = [503, 204];
        await CacheInvalidation.storeAddressChanged(TEST_TENANT_ID);
        await drainStorefrontRevalidation();
        /** The retry job is dispatched 1 s later; the sync driver runs it in-process after that delay. */
        for (let waited = 0; sent.length < 2 && waited < 5000; waited += 50) {
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
        assert.lengthOf(sent, 2, "first attempt + one retry");
        assert.equal(sent[0]!.body.id, sent[1]!.body.id, "a retry keeps the id so the receiver can dedupe");
        assert.deepEqual(sent[1]!.body.tags, [`t:${TEST_TENANT_SLUG}:pagerefs`]);

        sent.length = 0;
        statuses = [401];
        await CacheInvalidation.storeAddressChanged(TEST_TENANT_ID);
        await drainStorefrontRevalidation();
        assert.lengthOf(sent, 1, "a 4xx is a contract or secret mismatch, never retried");
    });

    test("nothing is queued or sent when the webhook is not configured", async ({ assert }) => {
        storefrontConfig.revalidate.secret = null;
        await CacheInvalidation.productChanged(TEST_TENANT_ID, 1);
        assert.lengthOf(pendingStorefrontRevalidation(), 0);
        await drainStorefrontRevalidation();
        assert.lengthOf(sent, 0);
    });
});

test.group("Storefront revalidation — time boundaries", (group) => {
    const saved = { ...storefrontConfig.revalidate };

    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await ensureOtherTenant();
        sent.length = 0;
        storefrontConfig.revalidate.url = "http://web.internal:3000/internal/revalidate";
        storefrontConfig.revalidate.secret = SECRET;
        storefrontConfig.revalidate.coalesceMs = 60_000;
        resetStorefrontRevalidation();
        setRevalidateTransport(async (url, init) => {
            sent.push({ url, headers: init.headers, body: JSON.parse(init.body), raw: init.body });
            return { status: 204 };
        });
        return async () => {
            resetStorefrontRevalidation();
            setRevalidateTransport(null);
            Object.assign(storefrontConfig.revalidate, saved);
            await truncate();
        };
    });

    test("a deal and a sale window crossing the sweep window revalidate exactly their shop's tags", async ({ assert }) => {
        const now = DateTime.utc();
        const dealProduct = await createProduct({ fa: { name: "د" }, en: { name: "Deal" } });
        const saleProduct = await createProduct({ fa: { name: "ح" }, en: { name: "Sale" } });
        const untouched = await createProduct({ fa: { name: "ث" }, en: { name: "Quiet" } });
        await createDeal(dealProduct, { startsAt: now.minus({ seconds: 20 }), endsAt: now.plus({ days: 1 }) });
        await createDeal(untouched, { startsAt: now.minus({ days: 1 }), endsAt: now.plus({ days: 1 }) });
        saleProduct.salePrice = 1;
        saleProduct.saleEndsAt = now.minus({ seconds: 10 });
        await saleProduct.save();

        const hits = await boundaryHits(now.minus({ minutes: 1 }).toJSDate(), now.toJSDate());
        assert.deepEqual([...hits.keys()], [String(TEST_TENANT_ID)]);
        assert.sameMembers(
            [...hits.get(String(TEST_TENANT_ID))!],
            ["deals", "catalog", "collections", `product:${dealProduct.id}`, `product:${saleProduct.id}`],
        );

        const shops = await sweepStorefrontBoundaries(now.minus({ minutes: 1 }).toJSDate(), now.toJSDate());
        assert.equal(shops, 1);
        await drainStorefrontRevalidation();
        assert.lengthOf(sent, 1);
        assert.equal(sent[0]!.body.tenant_slug, TEST_TENANT_SLUG);
        assert.notInclude(sent[0]!.body.tags, `t:${TEST_TENANT_SLUG}:product:${untouched.id}`);
    });

    test("the sweep drops the API's own cached detail and list, so the storefront's re-read sees the new price", async ({
        client,
        assert,
    }) => {
        const product = await createProduct({ fa: { name: "ف" }, en: { name: "Flip" } });
        const detail = () => client.get(`/api/v1/products/${product.id}`).header("Accept-Language", "en");
        const list = () => client.get(`/api/v1/products?include=${product.id}`).header("Accept-Language", "en");
        assert.isFalse((await detail()).body().data.on_sale);
        assert.isFalse((await list()).body().data[0].on_sale);

        /** The clock opens the sale: no write goes through CacheInvalidation. */
        const now = DateTime.utc();
        await db
            .from("products")
            .where("id", Number(product.id))
            .update({ sale_price: 1, sale_starts_at: now.minus({ seconds: 10 }).toSQL() });
        assert.isFalse((await detail()).body().data.on_sale, "still the cached pre-boundary detail");

        await sweepStorefrontBoundaries(now.minus({ minutes: 1 }).toJSDate(), now.toJSDate());
        assert.isTrue((await detail()).body().data.on_sale);
        assert.isTrue((await list()).body().data[0].on_sale);
        await drainStorefrontRevalidation();
        assert.include(sent[0]!.body.tags, `t:${TEST_TENANT_SLUG}:product:${product.id}`);
    });

    test("a window that already passed is not sent again by the next sweep", async ({ assert }) => {
        const now = DateTime.utc();
        const product = await createProduct({ fa: { name: "د" }, en: { name: "Deal" } });
        await createDeal(product, { startsAt: now.minus({ minutes: 3 }), endsAt: now.plus({ days: 1 }) });
        const hits = await boundaryHits(now.minus({ minutes: 1 }).toJSDate(), now.toJSDate());
        assert.equal(hits.size, 0);
    });

    test("a slide window on a live content page crossing the minute revalidates that page only", async ({ assert }) => {
        const now = DateTime.utc();
        const endsAt = now.minus({ seconds: 20 }).toISO();
        const insertPage = async (slug: string, visible: boolean, flagged = true) => {
            const [page] = (await db
                .table("shop_pages")
                .insert({
                    tenant_id: TEST_TENANT_ID,
                    slug,
                    visible,
                    template_key: "bazaar",
                    draft: JSON.stringify({}),
                    draft_hash: "0".repeat(64),
                })
                .returning(["id"])) as Array<{ id: number }>;
            const [version] = (await db
                .table("shop_page_versions")
                .insert({
                    tenant_id: TEST_TENANT_ID,
                    page_id: page!.id,
                    number: 1,
                    document: JSON.stringify({ page: { zones: { main: [{ settings: { slides: [{ ends_at: endsAt }] } }] } } }),
                    document_hash: "0".repeat(64),
                    has_slide_windows: flagged,
                    source: "publish",
                    created_at: now.toSQL(),
                })
                .returning(["id"])) as Array<{ id: number }>;
            await db.from("shop_pages").where("id", page!.id).update({ published_version_id: version!.id });
            return Number(page!.id);
        };
        const live = await insertPage("live-campaign", true);
        await insertPage("hidden-campaign", false);
        /** Only versions flagged at publish time are scanned (the sweep never reads every live body). */
        await insertPage("unflagged-campaign", true, false);
        const hits = await boundaryHits(now.minus({ minutes: 1 }).toJSDate(), now.toJSDate());
        assert.deepEqual([...(hits.get(String(TEST_TENANT_ID)) ?? [])], [`page:${live}`]);
    });

    test("a Composer slide whose schedule opens inside the window revalidates the design", async ({ assert }) => {
        const now = DateTime.utc();
        const startsAt = now.minus({ seconds: 15 }).toISO();
        const [version] = (await db
            .table("storefront_design_versions")
            .insert({
                tenant_id: TEST_TENANT_ID,
                template_key: "bazaar",
                number: 1,
                document: JSON.stringify({
                    pages: { home: { zones: { main: [{ settings: { slides: [{ starts_at: startsAt }] } }] } } },
                }),
                document_hash: "0".repeat(64),
                source: "publish",
                created_at: now.toSQL(),
            })
            .returning(["id"])) as Array<{ id: number }>;
        await db.table("storefront_designs").insert({
            tenant_id: TEST_TENANT_ID,
            template_key: "bazaar",
            draft: JSON.stringify({}),
            draft_hash: "0".repeat(64),
            published_version_id: version!.id,
        });
        const hits = await boundaryHits(now.minus({ minutes: 1 }).toJSDate(), now.toJSDate());
        assert.deepEqual([...(hits.get(String(TEST_TENANT_ID)) ?? [])], ["design"]);
    });
});
