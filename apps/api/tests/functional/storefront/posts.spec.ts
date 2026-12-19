import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { storefrontConfig } from "#config/storefront";
import type User from "#models/user";
import { CacheKeys } from "#services/cache_keys";
import { mintPostPreviewToken } from "#services/posts/post_preview";
import { buildPostIndex, type PostIndexInput, POSTS_PAGE_SIZE } from "#services/posts/published_posts";
import { signRevalidateBody } from "#services/storefront_revalidate/signature";
import { createImage, dropOtherTenant, ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/composer";
import { createMember } from "#tests/helpers/members";
import {
    createPostApi,
    createWrittenPost,
    insertBarePosts,
    insertForeignPost,
    markPostPublished,
    markPostScheduled,
    publishPostApi,
    savePostDraft,
    textDocument,
} from "#tests/helpers/posts";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * The public blog (blog spec §3.6, §3.7, §3.16): every cached read (index, list, post, taxonomy,
 * sitemap, feed) is a cold miss then a warm hit that runs no SQL, passes the spec, and is busted by
 * the writes that change it; a post that is not live, an unknown archive, a malformed query or a page
 * past the end is a 404 that is never cached; the payload is an allowlist; the index is signed and
 * bounded; the preview read shows a draft only with a valid token.
 */

function get(client: ApiClient, url: string, locale = "fa") {
    return client.get(url).header("Accept-Language", locale);
}

async function cacheState(client: ApiClient, url: string): Promise<string | undefined> {
    return (await get(client, url)).header("x-raayti-cache");
}

const dataOf = <T>(body: unknown) => (body as { data: T }).data;

const adminMember = () => createMember({ role: "admin", displayName: "مدیر بلاگ" });

/** A live post (written + published by `admin`); returns its id. */
async function livePost(client: ApiClient, admin: User, title: string, text = "متن نوشته"): Promise<number> {
    const { id, revision } = await createWrittenPost(client, admin, title, text);
    (await publishPostApi(client, admin, id, { base_revision: revision })).assertStatus(200);
    return id;
}

async function patchPost(client: ApiClient, user: User, id: number, body: Record<string, unknown>) {
    const res = await client
        .patch(`/api/v1/admin/posts/${id}`)
        .loginAs(user)
        .json(body as never);
    res.assertStatus(200);
    return res;
}

async function createCategory(client: ApiClient, user: User, body: Record<string, unknown>): Promise<number> {
    const res = await client
        .post("/api/v1/admin/post-categories")
        .loginAs(user)
        .json(body as never);
    res.assertStatus(201);
    return dataOf<{ id: number }>(res.body()).id;
}

async function createTag(client: ApiClient, user: User, name: string, slug: string): Promise<number> {
    const res = await client
        .post("/api/v1/admin/post-tags")
        .loginAs(user)
        .json({ name: { fa: name }, slug });
    res.assertStatus(201);
    return dataOf<{ id: number }>(res.body()).id;
}

/** Spreads the given posts' `published_at` one hour apart, oldest first (deterministic order). */
async function stagger(ids: number[]): Promise<void> {
    const base = DateTime.utc().minus({ days: 1 });
    for (const [index, id] of ids.entries()) {
        await db
            .connection("postgres_admin")
            .from("shop_posts")
            .where("id", id)
            .update({ published_at: base.plus({ hours: index }).toSQL()! });
    }
}

test.group("Storefront blog", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
        await ensureOtherTenant();
    });
    group.teardown(async () => {
        await dropOtherTenant();
    });

    test("every cached read: a cold miss, then a warm hit that runs no SQL and passes the spec", async ({ client, assert }) => {
        const admin = await adminMember();
        const category = await createCategory(client, admin, { name: { fa: "راهنما", en: "Guides" }, slug: "guides" });
        const tag = await createTag(client, admin, "گوشی", "phones");
        const post = await livePost(client, admin, "راهنمای خرید");
        await patchPost(client, admin, post, { primary_category_id: category, tag_ids: [tag], slug: "buying-guide" });
        await cache.clear();

        for (const url of [
            "/api/v1/storefront/posts/index",
            "/api/v1/storefront/posts",
            `/api/v1/storefront/posts?category=${category}`,
            `/api/v1/storefront/posts?tag=${tag}`,
            "/api/v1/storefront/posts?pinned=true",
            `/api/v1/storefront/posts/${post}`,
            "/api/v1/storefront/posts/categories",
            `/api/v1/storefront/posts/categories/${category}`,
            `/api/v1/storefront/posts/tags/${tag}`,
            "/api/v1/storefront/posts/sitemap",
            "/api/v1/storefront/posts/feed",
        ]) {
            const cold = await get(client, url);
            cold.assertStatus(200);
            cold.assertAgainstApiSpec();
            const warm = await get(client, url);
            warm.assertStatus(200);
            warm.assertAgainstApiSpec();
            assert.equal(warm.header("x-raayti-cache"), "hit", url);
            assert.include(warm.header("server-timing"), "db;desc=none", url);
            assert.deepEqual(warm.body(), cold.body(), url);
        }

        const index = dataOf<Record<string, unknown>>((await get(client, "/api/v1/storefront/posts/index")).body());
        assert.deepEqual(index, {
            posts: { "buying-guide": post },
            redirects: { [Object.keys(index.redirects as object)[0]!]: post },
            categories: { guides: { id: category, pages: 1 } },
            category_redirects: {},
            tags: { phones: { id: tag, pages: 1 } },
            blog_pages: 1,
        });
        const show = dataOf<Record<string, any>>((await get(client, `/api/v1/storefront/posts/${post}`)).body());
        assert.equal(show.title, "راهنمای خرید");
        assert.equal(show.author_name, "مدیر بلاگ");
        assert.deepEqual(show.primary_category, { id: category, slug: "guides", name: "راهنما" });
        assert.deepEqual(show.tags, [{ id: tag, slug: "phones", name: "گوشی" }]);
        const english = dataOf<Record<string, any>>((await get(client, `/api/v1/storefront/posts/${post}`, "en")).body());
        assert.equal(english.title, "راهنمای خرید", "no English version: Persian text");
        assert.equal(english.primary_category.name, "Guides");
        const sitemap = dataOf<{ entries: Array<{ kind: string; slug: string }> }>(
            (await get(client, "/api/v1/storefront/posts/sitemap")).body(),
        );
        assert.deepEqual(
            sitemap.entries.map((entry) => [entry.kind, entry.slug]),
            [
                ["index", ""],
                ["post", "buying-guide"],
                ["category", "guides"],
            ],
            "a tag needs two live posts to be listed",
        );
        const feed = dataOf<{ items: Array<{ id: number; categories: string[] }> }>(
            (await get(client, "/api/v1/storefront/posts/feed")).body(),
        );
        assert.deepEqual(
            feed.items.map((item) => [item.id, item.categories]),
            [[post, ["راهنما"]]],
        );
    });

    test("the public payload is an allowlist: no draft, hash, schedule or actor ever leaves", async ({ client, assert }) => {
        const admin = await adminMember();
        const post = await livePost(client, admin, "نوشته");
        const cover = await createImage("cover");
        await patchPost(client, admin, post, { cover_media_id: Number(cover.id), cover_alt: { fa: "جلد" } });
        const revision = dataOf<{ revision: number }>(
            (await client.get(`/api/v1/admin/posts/${post}`).loginAs(admin)).body(),
        ).revision;
        (
            await savePostDraft(client, admin, post, { base_revision: revision, document: textDocument("SECRET-DRAFT-TEXT") })
        ).assertStatus(200);
        for (const url of [`/api/v1/storefront/posts/${post}`, "/api/v1/storefront/posts", "/api/v1/storefront/posts/feed"]) {
            const res = await get(client, url);
            res.assertStatus(200);
            const json = JSON.stringify(res.body());
            assert.notInclude(json, "SECRET-DRAFT-TEXT", url);
            for (const secret of ["draft", "draft_hash", "scheduled_document", "scheduled_by", "created_by", "updated_by"]) {
                assert.notInclude(json, `"${secret}"`, `${url} ${secret}`);
            }
        }
        const card = dataOf<Array<Record<string, any>>>((await get(client, "/api/v1/storefront/posts")).body())[0]!;
        assert.equal(card.cover.media_id, Number(cover.id));
        assert.equal(card.cover.alt, "جلد");
    });

    test("404 for a draft, hidden, trashed, scheduled, foreign and unknown post — and a 404 leaves no cache entry", async ({
        client,
        assert,
    }) => {
        const admin = await adminMember();
        const draft = (await createWrittenPost(client, admin, "پیش‌نویس")).id;
        const hidden = await livePost(client, admin, "پنهان");
        (await client.post(`/api/v1/admin/posts/${hidden}/visibility`).loginAs(admin).json({ visible: false })).assertStatus(200);
        const trashed = await livePost(client, admin, "دور");
        (await client.delete(`/api/v1/admin/posts/${trashed}`).loginAs(admin)).assertStatus(204);
        const scheduled = (await createWrittenPost(client, admin, "زمان‌بندی")).id;
        await markPostScheduled(scheduled);
        const foreign = await insertForeignPost();
        await markPostPublished(foreign);
        for (const id of [draft, hidden, trashed, scheduled, foreign, 9_999_999]) {
            (await get(client, `/api/v1/storefront/posts/${id}`)).assertStatus(404);
            assert.isFalse(await cache.has({ key: CacheKeys.storefront.post(TEST_TENANT_ID, id, "fa") }), String(id));
        }
        for (const raw of ["abc", "0", "01", "1e3"]) {
            (await get(client, `/api/v1/storefront/posts/${raw}`)).assertStatus(404);
        }
        const index = dataOf<{ posts: object }>((await get(client, "/api/v1/storefront/posts/index")).body());
        assert.deepEqual(index.posts, {});
        assert.deepEqual(dataOf((await get(client, "/api/v1/storefront/posts")).body()), []);
    });

    test("pagination: a fixed page size, past-end 404 uncached, malformed queries 404, unknown params not keyed", async ({
        client,
        assert,
    }) => {
        const ids = await insertBarePosts(POSTS_PAGE_SIZE + 1, { prefix: "p" });
        for (const id of ids) await markPostPublished(id);
        await stagger(ids);

        const first = await get(client, "/api/v1/storefront/posts");
        first.assertAgainstApiSpec();
        assert.deepEqual(first.body().meta, { page: 1, per_page: POSTS_PAGE_SIZE, total: POSTS_PAGE_SIZE + 1, last_page: 2 });
        assert.equal(first.body().data[0].id, ids.at(-1), "newest first");
        const second = await get(client, "/api/v1/storefront/posts?page=2");
        assert.deepEqual(
            second.body().data.map((card: { id: number }) => card.id),
            [ids[0]],
        );
        assert.equal(dataOf<{ blog_pages: number }>((await get(client, "/api/v1/storefront/posts/index")).body()).blog_pages, 2);

        (await get(client, "/api/v1/storefront/posts?page=3")).assertStatus(404);
        assert.isFalse(await cache.has({ key: CacheKeys.storefront.postList(TEST_TENANT_ID, { page: 3 }, "fa") }));
        for (const query of ["page=0", "page=01", "page=abc", "page=1&page=2", "category=99", "tag=99", "pinned=maybe"]) {
            (await get(client, `/api/v1/storefront/posts?${query}`)).assertStatus(404);
        }
        assert.equal(await cacheState(client, "/api/v1/storefront/posts?page=2&utm_source=x&per_page=100"), "hit");
        assert.equal(await cacheState(client, "/api/v1/storefront/posts?page=1&exclude=5"), "hit");
    });

    test("archives: a category lists its subcategories' posts, a tag its own, one filter at most", async ({ client, assert }) => {
        const admin = await adminMember();
        const parent = await createCategory(client, admin, { name: { fa: "فناوری" }, slug: "tech" });
        const child = await createCategory(client, admin, { name: { fa: "گوشی" }, slug: "phones", parent_id: parent });
        await createCategory(client, admin, { name: { fa: "خالی" }, slug: "empty" });
        const tag = await createTag(client, admin, "بررسی", "review");
        const a = await livePost(client, admin, "الف");
        const b = await livePost(client, admin, "ب");
        await patchPost(client, admin, a, { category_ids: [child], tag_ids: [tag] });
        await patchPost(client, admin, b, { category_ids: [parent], tag_ids: [tag] });

        const ids = async (url: string) =>
            (await get(client, url))
                .body()
                .data.map((card: { id: number }) => card.id)
                .sort((x: number, y: number) => x - y);
        assert.deepEqual(
            await ids(`/api/v1/storefront/posts?category=${parent}`),
            [a, b].sort((x, y) => x - y),
        );
        assert.deepEqual(await ids(`/api/v1/storefront/posts?category=${child}`), [a]);
        assert.deepEqual(
            await ids(`/api/v1/storefront/posts?tag=${tag}`),
            [a, b].sort((x, y) => x - y),
        );
        (await get(client, `/api/v1/storefront/posts?category=${parent}&tag=${tag}`)).assertStatus(404);

        const tree = dataOf<Array<{ slug: string; post_count: number; children: Array<{ slug: string; post_count: number }> }>>(
            (await get(client, "/api/v1/storefront/posts/categories")).body(),
        );
        assert.deepEqual(
            tree.map((node) => [node.slug, node.post_count, node.children.map((c) => [c.slug, c.post_count])]),
            [["tech", 2, [["phones", 1]]]],
            "empty categories are left out",
        );
        const header = dataOf<{ parents: Array<{ slug: string }>; post_count: number }>(
            (await get(client, `/api/v1/storefront/posts/categories/${child}`)).body(),
        );
        assert.deepEqual(
            header.parents.map((p) => p.slug),
            ["tech"],
        );
        assert.equal(header.post_count, 1);
        const index = dataOf<{ categories: Record<string, { pages: number }> }>(
            (await get(client, "/api/v1/storefront/posts/index")).body(),
        );
        assert.equal(index.categories.empty!.pages, 1, "an empty category still has its first page");
        (await get(client, "/api/v1/storefront/posts/categories/9999")).assertStatus(404);
        (await get(client, "/api/v1/storefront/posts/tags/9999")).assertStatus(404);
    });

    test("a post carries prev / next and up to three related cards, never itself", async ({ client, assert }) => {
        const admin = await adminMember();
        const category = await createCategory(client, admin, { name: { fa: "دسته" }, slug: "cat" });
        const ids: number[] = [];
        for (const title of ["یک", "دو", "سه", "چهار", "پنج"]) ids.push(await livePost(client, admin, title));
        await stagger(ids);
        await patchPost(client, admin, ids[2]!, { primary_category_id: category });
        await patchPost(client, admin, ids[0]!, { primary_category_id: category });
        await cache.clear();
        const body = dataOf<{
            prev: { id: number } | null;
            next: { id: number } | null;
            related: Array<{ id: number }>;
        }>((await get(client, `/api/v1/storefront/posts/${ids[2]}`)).body());
        assert.equal(body.prev?.id, ids[1]);
        assert.equal(body.next?.id, ids[3]);
        assert.lengthOf(body.related, 3);
        assert.equal(body.related[0]!.id, ids[0], "same primary category first");
        assert.notInclude(
            body.related.map((card) => card.id),
            ids[2],
        );
        const oldest = dataOf<{ prev: unknown }>((await get(client, `/api/v1/storefront/posts/${ids[0]}`)).body());
        assert.isNull(oldest.prev);
    });

    test("related: the editor's live picks come first in their order, then the automatic rule fills to three", async ({
        client,
        assert,
    }) => {
        const admin = await adminMember();
        const ids: number[] = [];
        for (const title of ["یک", "دو", "سه", "چهار", "پنج", "شش"]) ids.push(await livePost(client, admin, title));
        await stagger(ids);
        const hidden = ids[1]!;
        await client
            .post(`/api/v1/admin/posts/${hidden}/visibility`)
            .loginAs(admin)
            .json({ visible: false } as never);
        await patchPost(client, admin, ids[5]!, { related_post_ids: [ids[0]!, hidden, ids[3]!] });
        const related = async () =>
            dataOf<{ related: Array<{ id: number }> }>(
                (await get(client, `/api/v1/storefront/posts/${ids[5]}`)).body(),
            ).related.map((card) => card.id);
        const first = await related();
        assert.lengthOf(first, 3);
        assert.deepEqual(first.slice(0, 2), [ids[0], ids[3]], "live picks first, in order; the hidden pick is left out");
        assert.notInclude(first, hidden);
        assert.notInclude(first, ids[5]);

        await patchPost(client, admin, ids[5]!, { related_post_ids: [ids[3]!, ids[0]!] });
        assert.deepEqual((await related()).slice(0, 2), [ids[3], ids[0]], "a reorder busts the post's cached payload");
    });

    test("busts: a republish refreshes the post and the lists but not the index; a rename, a hide and a taxonomy edit bust the index", async ({
        client,
        assert,
    }) => {
        const admin = await adminMember();
        const category = await createCategory(client, admin, { name: { fa: "قدیم" }, slug: "old-name" });
        const post = await livePost(client, admin, "نوشته");
        const other = await livePost(client, admin, "دیگری");
        await patchPost(client, admin, post, { primary_category_id: category });
        const urls = {
            index: "/api/v1/storefront/posts/index",
            list: "/api/v1/storefront/posts",
            post: `/api/v1/storefront/posts/${post}`,
            other: `/api/v1/storefront/posts/${other}`,
            categories: "/api/v1/storefront/posts/categories",
            sitemap: "/api/v1/storefront/posts/sitemap",
        };
        const warm = async () => {
            for (const url of Object.values(urls)) {
                await get(client, url);
                assert.equal(await cacheState(client, url), "hit", url);
            }
        };

        await warm();
        const revision = dataOf<{ revision: number }>(
            (await client.get(`/api/v1/admin/posts/${post}`).loginAs(admin)).body(),
        ).revision;
        const saved = await savePostDraft(client, admin, post, { base_revision: revision, document: textDocument("تازه") });
        (
            await publishPostApi(client, admin, post, { base_revision: dataOf<{ revision: number }>(saved.body()).revision })
        ).assertStatus(200);
        assert.equal(await cacheState(client, urls.post), "miss", "its body changed");
        assert.equal(await cacheState(client, urls.list), "miss", "cards and order");
        assert.equal(await cacheState(client, urls.other), "miss", "prev / next / related cards");
        assert.equal(await cacheState(client, urls.index), "hit", "no slug or liveness change");

        await warm();
        await patchPost(client, admin, post, { slug: "renamed" });
        for (const key of ["index", "list", "post", "sitemap"] as const) {
            assert.equal(await cacheState(client, urls[key]), "miss", key);
        }
        assert.include(
            Object.values(dataOf<{ redirects: Record<string, number> }>((await get(client, urls.index)).body()).redirects),
            post,
            "the old slug redirects",
        );

        await warm();
        (await client.post(`/api/v1/admin/posts/${post}/visibility`).loginAs(admin).json({ visible: false })).assertStatus(200);
        assert.equal(await cacheState(client, urls.index), "miss");
        (await get(client, urls.post)).assertStatus(404);
        (await client.post(`/api/v1/admin/posts/${post}/visibility`).loginAs(admin).json({ visible: true })).assertStatus(200);

        await warm();
        (
            await client
                .patch(`/api/v1/admin/post-categories/${category}`)
                .loginAs(admin)
                .json({ name: { fa: "تازه" } })
        ).assertStatus(200);
        for (const key of ["index", "list", "post", "categories"] as const) {
            assert.equal(await cacheState(client, urls[key]), "miss", key);
        }
        assert.equal(
            dataOf<{ primary_category: { name: string } }>((await get(client, urls.post)).body()).primary_category.name,
            "تازه",
        );

        await warm();
        (await client.delete(`/api/v1/admin/posts/${post}`).loginAs(admin)).assertStatus(204);
        assert.equal(await cacheState(client, urls.index), "miss");
        (await get(client, urls.post)).assertStatus(404);
    });

    test("an SEO-only edit busts the post, not the index", async ({ client, assert }) => {
        const admin = await adminMember();
        const post = await livePost(client, admin, "نوشته");
        const url = `/api/v1/storefront/posts/${post}`;
        await get(client, url);
        await get(client, "/api/v1/storefront/posts/index");
        await patchPost(client, admin, post, { seo: { fa: { description: "توضیح تازه" } } });
        assert.equal(await cacheState(client, url), "miss");
        assert.equal(await cacheState(client, "/api/v1/storefront/posts/index"), "hit");
        assert.equal(dataOf<{ seo: { description: string } }>((await get(client, url)).body()).seo.description, "توضیح تازه");
    });

    test("with the shared secret set, the posts index answers only the proxy's signed request", async ({ client, assert }) => {
        const admin = await adminMember();
        await livePost(client, admin, "نوشته");
        const tenantRef = String(TEST_TENANT_ID);
        const secret = "posts-index-test-secret-0123456789abcdef";
        storefrontConfig.postsIndex.secret = secret;
        try {
            const index = (headers: Record<string, string>) => {
                let request = client.get("/api/v1/storefront/posts/index").header("x-raayti-tenant", tenantRef);
                for (const [name, value] of Object.entries(headers)) request = request.header(name, value);
                return request;
            };
            const now = Math.floor(Date.now() / 1000);
            (await index({})).assertStatus(404);
            (await index({ "x-raayti-posts-index": `t=${now},v1=${"0".repeat(64)}` })).assertStatus(404);
            (await index({ "x-raayti-posts-index": signRevalidateBody(`pages-index|${tenantRef}`, secret, now) })).assertStatus(
                404,
            );
            (
                await index({ "x-raayti-posts-index": signRevalidateBody(`posts-index|${OTHER_TENANT_ID}`, secret, now) })
            ).assertStatus(404);
            (
                await index({ "x-raayti-posts-index": signRevalidateBody(`posts-index|${tenantRef}`, secret, now - 1000) })
            ).assertStatus(404);
            const signed = await index({
                "x-raayti-posts-index": signRevalidateBody(`posts-index|${tenantRef}`, secret, now),
            });
            signed.assertStatus(200);
            assert.lengthOf(Object.keys(signed.body().data.posts), 1);
        } finally {
            storefrontConfig.postsIndex.secret = null;
        }
    });

    test("the preview read shows a draft only with a valid token, never cached", async ({ client, assert }) => {
        const admin = await adminMember();
        const post = (await createWrittenPost(client, admin, "پیش‌نمایش", "متن پیش‌نویس")).id;
        const secret = "post-preview-test-secret-0123456789";
        storefrontConfig.postPreview.secret = secret;
        try {
            const { token } = mintPostPreviewToken(null, TEST_TENANT_ID, post);
            const res = await get(client, `/api/v1/storefront/posts/preview?token=${encodeURIComponent(token)}`);
            res.assertStatus(200);
            res.assertAgainstApiSpec();
            assert.equal(res.header("cache-control"), "private, no-store");
            assert.equal(res.header("x-robots-tag"), "noindex");
            assert.equal(res.body().data.title, "پیش‌نمایش");
            assert.include(JSON.stringify(res.body().data.document), "متن پیش‌نویس");

            const expired = mintPostPreviewToken(null, TEST_TENANT_ID, post, Math.floor(Date.now() / 1000) - 3600).token;
            const foreign = mintPostPreviewToken(null, OTHER_TENANT_ID, post).token;
            const tampered = token.replace(/.$/, (char) => (char === "0" ? "1" : "0"));
            for (const bad of ["", "nope", expired, foreign, tampered]) {
                (await get(client, `/api/v1/storefront/posts/preview?token=${encodeURIComponent(bad)}`)).assertStatus(404);
            }
            (await get(client, "/api/v1/storefront/posts/preview")).assertStatus(404);
        } finally {
            storefrontConfig.postPreview.secret = null;
        }
    });

    test("the index stays bounded: the worst case (every cap, longest Persian slugs) serializes under 2 MB", ({ assert }) => {
        const slug = (prefix: string, index: number) => `${prefix}${index}-${"پ".repeat(80)}`.slice(0, 80);
        const input: PostIndexInput = {
            posts: Array.from({ length: 2000 }, (_, i) => ({ id: i + 1, slug: slug("a", i) })),
            postSlugs: Array.from({ length: 6000 }, (_, i) => ({ postId: (i % 2000) + 1, slug: slug("b", i) })),
            categories: Array.from({ length: 200 }, (_, i) => ({ id: i + 1, slug: slug("c", i), parentId: null })),
            categorySlugs: Array.from({ length: 600 }, (_, i) => ({ categoryId: (i % 200) + 1, slug: slug("d", i) })),
            tags: Array.from({ length: 1000 }, (_, i) => ({ id: i + 1, slug: slug("e", i) })),
            categoryLinks: Array.from({ length: 2000 }, (_, i) => ({ postId: i + 1, categoryId: (i % 200) + 1 })),
            tagLinks: Array.from({ length: 2000 }, (_, i) => ({ postId: i + 1, tagId: (i % 1000) + 1 })),
        };
        const index = buildPostIndex(input);
        assert.lengthOf(Object.keys(index.posts), 2000);
        assert.lengthOf(Object.keys(index.redirects), 6000);
        assert.lengthOf(Object.keys(index.categories), 200);
        assert.lengthOf(Object.keys(index.category_redirects), 600);
        assert.lengthOf(Object.keys(index.tags), 1000);
        const bytes = Buffer.byteLength(JSON.stringify({ data: index }), "utf8");
        assert.isBelow(bytes, 2 * 1024 * 1024, `${bytes} bytes`);
    });

    test("a never-published post scheduled for later stays out of every public read", async ({ client, assert }) => {
        const admin = await adminMember();
        const post = await createPostApi(client, admin, { title: { fa: "بعداً" } });
        await markPostScheduled(post.id);
        assert.deepEqual(dataOf((await get(client, "/api/v1/storefront/posts")).body()), []);
        const sitemap = dataOf<{ entries: unknown[] }>((await get(client, "/api/v1/storefront/posts/sitemap")).body());
        assert.deepEqual(sitemap.entries, []);
    });
});
