import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import type User from "#models/user";
import { CacheInvalidation } from "#services/cache_invalidation";
import { CacheKeys } from "#services/cache_keys";
import {
    createImage,
    createOwner,
    dropOtherTenant,
    ensureOtherTenant,
    readyToWrite,
    startSession,
    tab,
    useTemplate,
} from "#tests/helpers/composer";
import {
    adminDelete,
    adminPatch,
    adminPost,
    createPageApi,
    insertForeignPage,
    pageDraft,
    publishFilled,
    savePage,
} from "#tests/helpers/pages";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Public content pages (spec §6.1, §6.5): the index, one page and the sitemap are cached (cold miss,
 * warm hit), each write busts exactly what it changed, a page that is not live is a 404 that is never
 * cached, and the public payload is an allowlist.
 */

function get(client: ApiClient, url: string, locale = "fa") {
    return client.get(url).header("Accept-Language", locale);
}

async function cacheState(client: ApiClient, url: string): Promise<string | undefined> {
    const res = await get(client, url);
    return res.header("x-calibra-cache");
}

/** An owner + editor and a live page made from `preset`. */
async function livePage(
    client: ApiClient,
    owner: User,
    editor: ReturnType<typeof tab>,
    preset: string,
    title: { fa: string; en?: string },
) {
    const page = await createPageApi(client, owner, { preset, title });
    (await publishFilled(editor, page.id)).assertStatus(200);
    return page;
}

test.group("Storefront content pages", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
        await ensureOtherTenant();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
        await dropOtherTenant();
    });

    async function setup(client: ApiClient) {
        const owner = await createOwner();
        const editor = tab(client, await startSession(client, owner));
        await readyToWrite(editor);
        return { owner, editor };
    }

    test("index, page and sitemap: a cold miss, then a warm hit that runs no SQL", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const about = await livePage(client, owner, editor, "about", { fa: "درباره ما", en: "About us" });
        (await adminPatch(client, owner, `/api/v1/admin/pages/${about.id}`, { slug: "company" })).assertStatus(200);
        await cache.clear();

        for (const url of [
            "/api/v1/storefront/pages/index",
            `/api/v1/storefront/pages/${about.id}`,
            "/api/v1/storefront/pages/sitemap",
        ]) {
            const cold = await get(client, url);
            cold.assertStatus(200);
            assert.equal(cold.header("x-calibra-cache"), "miss", url);
            const warm = await get(client, url);
            warm.assertStatus(200);
            warm.assertAgainstApiSpec();
            assert.equal(warm.header("x-calibra-cache"), "hit", url);
            assert.include(warm.header("server-timing"), "db;desc=none", url);
            assert.deepEqual(warm.body(), cold.body(), url);
        }

        const index = (await get(client, "/api/v1/storefront/pages/index")).body().data;
        assert.deepEqual(index, { pages: [{ id: about.id, slug: "company" }], redirects: { about: about.id } });
        const sitemap = (await get(client, "/api/v1/storefront/pages/sitemap")).body().data;
        assert.match(sitemap.base_url, /^https?:\/\//);
        assert.deepEqual(
            sitemap.entries.map((entry: { slug: string; has_en: boolean }) => [entry.slug, entry.has_en]),
            [["company", true]],
        );
        const page = (await get(client, `/api/v1/storefront/pages/${about.id}`, "en")).body().data;
        assert.deepEqual(page.title, { fa: "درباره ما", en: "About us" });
        assert.isTrue(page.has_en);
    });

    test("the public payload is an allowlist: no draft, hash, schedule or actor ever leaves", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const page = await livePage(client, owner, editor, "contact", { fa: "تماس" });
        const image = await createImage("og");
        await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { og_image_id: Number(image.id) });
        await db
            .connection("postgres_admin")
            .table("settings")
            .insert({
                tenant_id: TEST_TENANT_ID,
                group_key: "general",
                key: "store_postcode",
                value: JSON.stringify("1234567890"),
                type: "string",
            });
        await cache.clear();
        const res = await get(client, `/api/v1/storefront/pages/${page.id}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body().data;
        assert.sameMembers(Object.keys(body), [
            "id",
            "slug",
            "title",
            "seo",
            "noindex",
            "has_en",
            "og_image",
            "published_at",
            "business_address",
            "document",
            "refs",
        ]);
        const json = JSON.stringify(res.body());
        for (const secret of ["draft", "draft_hash", "scheduled_document", "scheduled_by", "created_by", "updated_by"]) {
            assert.notInclude(json, `"${secret}"`, secret);
        }
        assert.deepEqual(body.og_image, { media_id: Number(image.id) });
        assert.property(body.refs.media, String(image.id));
        assert.equal(body.business_address.postcode, "1234567890");
        assert.isFalse(body.has_en);
    });

    test("404 for a draft, a hidden, a trashed, an unknown and a foreign page — and a 404 leaves no cache entry", async ({
        client,
        assert,
    }) => {
        const { owner, editor } = await setup(client);
        const draft = await createPageApi(client, owner, { preset: "blank", title: { fa: "پیش‌نویس" } });
        const hidden = await livePage(client, owner, editor, "blank", { fa: "پنهان" });
        await adminPost(client, owner, `/api/v1/admin/pages/${hidden.id}/visibility`, { visible: false });
        const trashed = await livePage(client, owner, editor, "blank", { fa: "دور" });
        await adminDelete(client, owner, `/api/v1/admin/pages/${trashed.id}`);
        const foreign = await insertForeignPage();
        for (const id of [draft.id, hidden.id, trashed.id, foreign, 9_999_999]) {
            (await get(client, `/api/v1/storefront/pages/${id}`)).assertStatus(404);
            assert.isFalse(await cache.has({ key: CacheKeys.storefront.page(TEST_TENANT_ID, id, "fa") }), String(id));
        }
        for (const raw of ["abc", "0", "01", "1e3", "%2e%2e"]) {
            (await get(client, `/api/v1/storefront/pages/${raw}`)).assertStatus(404);
        }
        const index = (await get(client, "/api/v1/storefront/pages/index")).body().data;
        assert.deepEqual(index.pages, []);
    });

    test("publishing page A leaves page B's cached payload in place", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const a = await livePage(client, owner, editor, "blank", { fa: "الف" });
        const b = await livePage(client, owner, editor, "blank", { fa: "ب" });
        await cache.clear();
        await get(client, `/api/v1/storefront/pages/${a.id}`);
        await get(client, `/api/v1/storefront/pages/${b.id}`);
        await get(client, "/api/v1/storefront/pages/index");

        const draft = await pageDraft(editor, a.id);
        const saved = await savePage(
            editor,
            a.id,
            {
                ...draft.document,
                page: {
                    ...draft.document.page,
                    zones: {
                        main: [
                            ...draft.document.page.zones.main!,
                            { id: "s_spacer_01", type: "bazaar.spacer", v: 1, settings: {} },
                        ],
                    },
                },
            },
            draft.revision,
        );
        (await editor.post(`/api/v1/composer/pages/${a.id}/publish`, { base_revision: saved.body().data.revision })).assertStatus(
            200,
        );

        assert.equal(await cacheState(client, `/api/v1/storefront/pages/${b.id}`), "hit");
        assert.equal(
            await cacheState(client, "/api/v1/storefront/pages/index"),
            "hit",
            "a republish changes no slug or liveness",
        );
        assert.equal(await cacheState(client, `/api/v1/storefront/pages/${a.id}`), "miss");
    });

    test("rename, visibility and trash bust the index; a rename busts the design and the banners; SEO busts neither", async ({
        client,
        assert,
    }) => {
        const { owner, editor } = await setup(client);
        const page = await livePage(client, owner, editor, "blank", { fa: "صفحه" });
        const urls = {
            index: "/api/v1/storefront/pages/index",
            page: `/api/v1/storefront/pages/${page.id}`,
            design: "/api/v1/storefront/design",
            banners: "/api/v1/storefront/placements",
            sitemap: "/api/v1/storefront/pages/sitemap",
        };
        const warm = async () => {
            for (const url of Object.values(urls)) {
                await get(client, url);
                assert.equal(await cacheState(client, url), "hit", url);
            }
        };

        await warm();
        (
            await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { seo: { fa: { description: "توضیح تازه" } } })
        ).assertStatus(200);
        assert.equal(await cacheState(client, urls.page), "miss", "SEO is in the payload");
        assert.equal(await cacheState(client, urls.index), "hit");
        assert.equal(await cacheState(client, urls.design), "hit", "SEO resolves no link");

        await warm();
        (await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { slug: "renamed" })).assertStatus(200);
        for (const key of ["index", "page", "design", "banners", "sitemap"] as const) {
            assert.equal(await cacheState(client, urls[key]), "miss", key);
        }

        await warm();
        (await adminPost(client, owner, `/api/v1/admin/pages/${page.id}/visibility`, { visible: false })).assertStatus(200);
        assert.equal(await cacheState(client, urls.index), "miss");
        assert.deepEqual((await get(client, urls.index)).body().data.pages, []);

        await adminPost(client, owner, `/api/v1/admin/pages/${page.id}/visibility`, { visible: true });
        await warm();
        (await adminDelete(client, owner, `/api/v1/admin/pages/${page.id}`)).assertStatus(204);
        assert.equal(await cacheState(client, urls.index), "miss");
        (await get(client, urls.page)).assertStatus(404);
    });

    test("a taxonomy rename busts page payloads (pagerefs), and so does a General settings address change", async ({
        client,
        assert,
    }) => {
        const { owner, editor } = await setup(client);
        const page = await livePage(client, owner, editor, "blank", { fa: "صفحه" });
        await get(client, `/api/v1/storefront/pages/${page.id}`);
        assert.equal(await cacheState(client, `/api/v1/storefront/pages/${page.id}`), "hit");

        /** Every taxonomy write calls this helper (a category rename, a brand edit, …). */
        await CacheInvalidation.taxonomyChanged(TEST_TENANT_ID);
        assert.equal(await cacheState(client, `/api/v1/storefront/pages/${page.id}`), "miss");

        assert.equal(await cacheState(client, `/api/v1/storefront/pages/${page.id}`), "hit");
        const address = await client
            .patch("/api/v1/admin/settings/general")
            .withGuard("api")
            .loginAs(owner)
            .json({ store_address: { postcode: "1111111111" } });
        address.assertStatus(200);
        assert.equal(await cacheState(client, `/api/v1/storefront/pages/${page.id}`), "miss");
        const body = (await get(client, `/api/v1/storefront/pages/${page.id}`)).body().data;
        assert.equal(body.business_address.postcode, "1111111111");
    });

    test("a page link in the published footer resolves to the current slug and hides when the page is not live", async ({
        client,
        assert,
    }) => {
        const { owner, editor } = await setup(client);
        const page = await livePage(client, owner, editor, "about", { fa: "درباره ما" });
        const design = await editor.get("/api/v1/composer/design");
        const document = design.body().data.document;
        const footer = document.site.zones.footer.find((s: { type: string }) => s.type === "bazaar.footer_links");
        footer.settings.columns[0].links.push({ id: "l_about_001", link: { v: 1, kind: "shop_page", id: page.id } });
        const saved = await editor.put("/api/v1/composer/design", { document, base_revision: design.body().data.revision });
        saved.assertStatus(200);
        (await editor.post("/api/v1/composer/publish", { base_revision: saved.body().data.revision })).assertStatus(201);

        const refs = async () => (await get(client, "/api/v1/storefront/design?template=bazaar")).body().data.refs.links;
        assert.deepEqual((await refs())[`shop_page:${page.id}`], { slug: "about", label: "درباره ما", published: true });
        await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { slug: "who-we-are" });
        assert.equal((await refs())[`shop_page:${page.id}`].slug, "who-we-are");
        await adminDelete(client, owner, `/api/v1/admin/pages/${page.id}`);
        assert.isFalse((await refs())[`shop_page:${page.id}`].published);
    });
});
