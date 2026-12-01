import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { storefrontConfig } from "#config/storefront";
import type User from "#models/user";
import { CacheInvalidation } from "#services/cache_invalidation";
import { CacheKeys } from "#services/cache_keys";
import { signRevalidateBody } from "#services/storefront_revalidate/signature";
import {
    createImage,
    createOwner,
    dropOtherTenant,
    ensureOtherTenant,
    OTHER_TENANT_ID,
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
    fillPlaceholders,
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
            "preset",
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
        assert.equal(body.preset, "contact");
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
        const page = await livePage(client, owner, editor, "contact", { fa: "تماس" });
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
        assert.notProperty(await refs(), `shop_page:${page.id}`, "a link to a page that is not live is left out");
    });

    test("the shop address is public only on a page that shows it (a shown contact section with the address on)", async ({
        client,
        assert,
    }) => {
        const { owner, editor } = await setup(client);
        await client
            .patch("/api/v1/admin/settings/general")
            .withGuard("api")
            .loginAs(owner)
            .json({ store_address: { address_1: "Home address 12, Alley 3" } })
            .then((res) => res.assertStatus(200));
        const blank = await livePage(client, owner, editor, "blank", { fa: "بی‌آدرس" });
        const contact = await livePage(client, owner, editor, "contact", { fa: "تماس" });
        const address = async (id: number) => (await get(client, `/api/v1/storefront/pages/${id}`)).body().data.business_address;

        assert.isNull(await address(blank.id), "no contact section: no address");
        assert.equal((await address(contact.id)).address_1, "Home address 12, Alley 3");

        const draft = await pageDraft(editor, contact.id);
        const main = draft.document.page.zones.main!.map((section) =>
            section.type === "bazaar.contact_details"
                ? { ...section, settings: { ...section.settings, show_address: false } }
                : section,
        );
        const saved = await savePage(
            editor,
            contact.id,
            { ...draft.document, page: { ...draft.document.page, zones: { main } } },
            draft.revision,
        );
        saved.assertStatus(200);
        (
            await editor.post(`/api/v1/composer/pages/${contact.id}/publish`, { base_revision: saved.body().data.revision })
        ).assertStatus(200);
        assert.isNull(await address(contact.id), "Show address off: no address");
        const leaked = JSON.stringify((await get(client, `/api/v1/storefront/pages/${blank.id}`)).body());
        assert.notInclude(leaked, "Home address");
    });

    test("a link to a page shoppers cannot open never leaks its title or slug (page body and published design)", async ({
        client,
        assert,
    }) => {
        const { owner, editor } = await setup(client);
        const secret = await createPageApi(client, owner, {
            preset: "blank",
            title: { fa: "SECRET-LAUNCH-TITLE" },
            slug: "secret-launch",
        });
        const live = await livePage(client, owner, editor, "blank", { fa: "زنده" });
        const draft = await pageDraft(editor, live.id);
        const linking = {
            id: "s_rich_leak1",
            type: "bazaar.rich_text",
            v: 1,
            settings: {
                body: {
                    fa: {
                        v: 1,
                        blocks: [{ t: "p", runs: [{ text: "به زودی", link: { v: 1, kind: "shop_page", id: secret.id } }] }],
                    },
                },
            },
        };
        const saved = await savePage(
            editor,
            live.id,
            {
                ...draft.document,
                page: { ...draft.document.page, zones: { main: [...draft.document.page.zones.main!, linking] } },
            },
            draft.revision,
        );
        saved.assertStatus(200);
        (
            await editor.post(`/api/v1/composer/pages/${live.id}/publish`, { base_revision: saved.body().data.revision })
        ).assertStatus(200);

        const design = await editor.get("/api/v1/composer/design");
        const document = design.body().data.document;
        const footer = document.site.zones.footer.find((s: { type: string }) => s.type === "bazaar.footer_links");
        footer.settings.columns[0].links.push({ id: "l_secret_01", link: { v: 1, kind: "shop_page", id: secret.id } });
        const designSaved = await editor.put("/api/v1/composer/design", { document, base_revision: design.body().data.revision });
        designSaved.assertStatus(200);
        (await editor.post("/api/v1/composer/publish", { base_revision: designSaved.body().data.revision })).assertStatus(201);

        for (const url of [`/api/v1/storefront/pages/${live.id}`, "/api/v1/storefront/design?template=bazaar"]) {
            for (const locale of ["fa", "en"]) {
                const res = await get(client, url, locale);
                res.assertStatus(200);
                const json = JSON.stringify(res.body());
                assert.notInclude(json, "SECRET-LAUNCH-TITLE", url);
                assert.notInclude(json, "secret-launch", url);
                assert.notProperty(res.body().data.refs.links, `shop_page:${secret.id}`, url);
            }
        }
        /** The editor still sees it (it warns about the unpublished target). */
        const editorRefs = (await pageDraft(editor, live.id)) as unknown as {
            refs: { links: Record<string, { published: boolean }> };
        };
        assert.isFalse(editorRefs.refs.links[`shop_page:${secret.id}`]!.published);
    });

    test("an English title alone gives no English page: English copy must be published too", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const page = await livePage(client, owner, editor, "about", { fa: "درباره ما" });
        (await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { title: { en: "About us" } })).assertStatus(200);
        const payload = (await get(client, `/api/v1/storefront/pages/${page.id}`, "en")).body().data;
        assert.isFalse(payload.has_en, "Persian body only");
        assert.deepEqual(payload.title, { fa: "درباره ما" });
        const sitemap = (await get(client, "/api/v1/storefront/pages/sitemap")).body().data;
        assert.deepEqual(
            sitemap.entries.map((entry: { has_en: boolean }) => entry.has_en),
            [false],
        );

        /** English copy in a shown section, published: now the page has an English version. */
        const draft = await pageDraft(editor, page.id);
        const main = draft.document.page.zones.main!.map((section) =>
            section.type === "bazaar.page_heading"
                ? { ...section, settings: { ...section.settings, intro: { fa: "معرفی", en: "Who we are" } } }
                : section,
        );
        const saved = await savePage(
            editor,
            page.id,
            fillPlaceholders({ ...draft.document, page: { ...draft.document.page, zones: { main } } }),
            draft.revision,
        );
        saved.assertStatus(200);
        (
            await editor.post(`/api/v1/composer/pages/${page.id}/publish`, { base_revision: saved.body().data.revision })
        ).assertStatus(200);
        assert.isTrue((await get(client, `/api/v1/storefront/pages/${page.id}`, "en")).body().data.has_en);
        assert.isTrue((await get(client, "/api/v1/storefront/pages/sitemap")).body().data.entries[0].has_en);
    });

    test("with the shared secret set, the page index answers only the proxy's signed request", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        await livePage(client, owner, editor, "blank", { fa: "صفحه" });
        const tenantRef = String(TEST_TENANT_ID);
        const secret = "pages-index-test-secret-0123456789abcdef";
        storefrontConfig.pagesIndex.secret = secret;
        try {
            const index = (headers: Record<string, string>) => {
                let request = client.get("/api/v1/storefront/pages/index").header("x-calibra-tenant", tenantRef);
                for (const [name, value] of Object.entries(headers)) request = request.header(name, value);
                return request;
            };
            const now = Math.floor(Date.now() / 1000);
            (await index({})).assertStatus(404);
            (await index({ "x-calibra-pages-index": `t=${now},v1=${"0".repeat(64)}` })).assertStatus(404);
            const otherShop = signRevalidateBody(`pages-index|${OTHER_TENANT_ID}`, secret, now);
            (await index({ "x-calibra-pages-index": otherShop })).assertStatus(404);
            const stale = signRevalidateBody(`pages-index|${tenantRef}`, secret, now - 1000);
            (await index({ "x-calibra-pages-index": stale })).assertStatus(404);
            const signed = await index({ "x-calibra-pages-index": signRevalidateBody(`pages-index|${tenantRef}`, secret, now) });
            signed.assertStatus(200);
            assert.lengthOf(signed.body().data.pages, 1);
        } finally {
            storefrontConfig.pagesIndex.secret = null;
        }
    });
});
