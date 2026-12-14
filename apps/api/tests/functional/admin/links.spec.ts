import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import type { DesignDocument } from "@raayti/composer";
import type { LinkTarget } from "@raayti/links";
import { DateTime } from "luxon";

import User from "#models/user";
import {
    createImage,
    createOwner,
    dropOtherTenant,
    ensureOtherTenant,
    homeMain,
    loadDraft,
    OTHER_TENANT_ID,
    startSession,
    tab,
    useTemplate,
} from "#tests/helpers/composer";
import { insertForeignPost } from "#tests/helpers/posts";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

import { createAdmin, createBrand, createCategory, createProduct, createTag } from "../catalog/helpers.js";

interface SearchBody {
    data: { mode: string; results: LinkTarget[]; trail: LinkTarget[] };
}

interface ResolveBody {
    data: { targets: LinkTarget[]; paths: { input: string; link: unknown; target: LinkTarget | null }[] };
}

/** A product owned by the other shop, written past RLS. */
async function foreignProduct(name: string): Promise<number> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const [row] = (await admin
        .table("products")
        .insert({
            tenant_id: OTHER_TENANT_ID,
            type: "simple",
            sku: `FOREIGN-${Date.now()}`,
            status: "publish",
            regular_price: 1000,
            created_at: now,
            updated_at: now,
        })
        .returning("id")) as Array<{ id: number }>;
    const id = Number(row!.id);
    await admin.table("product_translations").insert({
        tenant_id: OTHER_TENANT_ID,
        product_id: id,
        locale: "fa",
        name,
        slug: `foreign-${id}`,
        created_at: now,
        updated_at: now,
    });
    return id;
}

async function dropForeign(): Promise<void> {
    const admin = db.connection("postgres_admin");
    await admin.from("product_translations").where("tenant_id", OTHER_TENANT_ID).delete();
    await admin.from("products").where("tenant_id", OTHER_TENANT_ID).delete();
}

test.group("Link picker: search + resolve", (group) => {
    let admin: User;
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await cache.clear();
        await ensureOtherTenant();
        admin = await createAdmin();
        return async () => {
            await dropForeign();
            await cleanup();
        };
    });
    group.teardown(async () => {
        await dropOtherTenant();
    });

    test("requires an authenticated admin", async ({ client }) => {
        (await client.get("/api/v1/admin/links/search")).assertStatus(401);
        (await client.get("/api/v1/admin/links/resolve")).assertStatus(401);
        const shopper = await User.create({
            email: "shopper@links.test",
            passwordHash: "Passw0rd1!",
            role: "customer",
            locale: "fa",
        });
        (await client.get("/api/v1/admin/links/search").loginAs(shopper)).assertStatus(401);
    });

    test("ranks mixed kinds and matches however Persian is typed", async ({ client, assert }) => {
        const phones = await createCategory({
            fa: { name: "گوشی موبایل", slug: "گوشی-موبایل" },
            en: { name: "Mobile phones", slug: "mobile-phones" },
        });
        await createProduct({ fa: { name: "قاب گوشی سیلیکونی" }, en: { name: "Silicone phone case" } });
        await createBrand({ fa: { name: "سامسونگ", slug: "samsung" }, en: { name: "Samsung", slug: "samsung" } });
        await createTag({ fa: { name: "کیف‌ دستی", slug: "handbag" }, en: { name: "Handbag", slug: "handbag" } });

        /** Arabic yeh typed for the Persian one; the category outranks the product that mentions it. */
        const res = await client
            .get("/api/v1/admin/links/search")
            .qs({ q: "گوشي" })
            .loginAs(admin)
            .header("Accept-Language", "fa");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const { mode, results } = (res.body() as SearchBody).data;
        assert.equal(mode, "search");
        assert.deepEqual(
            results.map((target) => target.kind),
            ["category", "product"],
        );
        assert.deepEqual(results[0]!.link, { v: 1, kind: "category", id: Number(phones.id) });
        assert.equal(results[0]!.path, `/category/${encodeURIComponent("گوشی-موبایل")}`);

        /** Arabic kaf, no ZWNJ. */
        const tag = (await client.get("/api/v1/admin/links/search").qs({ q: "كيف دستي" }).loginAs(admin)).body() as SearchBody;
        assert.deepEqual(
            tag.data.results.map((target) => target.kind),
            ["tag"],
        );

        const filtered = (
            await client.get("/api/v1/admin/links/search").qs({ q: "سامسونگ", kinds: "product,category" }).loginAs(admin)
        ).body() as SearchBody;
        assert.lengthOf(filtered.data.results, 0, "the brand is outside the requested kinds");
    });

    test("finds names written in the other script or language, after the label matches", async ({ client, assert }) => {
        const brand = await createBrand({ fa: { name: "سامسونگ", slug: "samsung" }, en: { name: "Samsung", slug: "samsung" } });
        const phone = await createProduct({ fa: { name: "گوشی موبایل اپل مدل iPhone 16" }, en: { name: "Apple iPhone 16" } });
        await createProduct({ fa: { name: "آیکون لایت طرح GAME OVER" }, en: { name: "Icon light" } });
        const find = async (q: string) => {
            const res = await client.get("/api/v1/admin/links/search").qs({ q }).loginAs(admin).header("Accept-Language", "fa");
            res.assertStatus(200);
            res.assertAgainstApiSpec();
            return (res.body() as SearchBody).data.results.map((target) => target.key);
        };
        assert.deepEqual(await find("samsung"), [`brand:${brand.id}`]);
        assert.deepEqual(await find("آیفون"), [`product:${phone.id}`]);
        assert.deepEqual(await find("iphone"), [`product:${phone.id}`]);
    });

    test("suggests pages and top categories, and browses the tree", async ({ client, assert }) => {
        const root = await createCategory({
            fa: { name: "کالای دیجیتال", slug: "digital" },
            en: { name: "Digital", slug: "digital" },
        });
        const child = await createCategory({
            fa: { name: "لپ‌تاپ", slug: "laptop" },
            en: { name: "Laptop", slug: "laptop" },
            parentId: root.id,
        });

        const suggest = (
            await client.get("/api/v1/admin/links/search").loginAs(admin).header("Accept-Language", "en")
        ).body() as SearchBody;
        assert.equal(suggest.data.mode, "suggest");
        const kinds = suggest.data.results.map((target) => target.kind);
        assert.includeMembers(kinds, ["page", "deals", "category"]);
        const top = suggest.data.results.find((target) => target.kind === "category")!;
        assert.equal(top.label, "Digital");
        assert.isTrue(top.has_children);

        const browse = await client
            .get("/api/v1/admin/links/search")
            .qs({ parent: Number(root.id) })
            .loginAs(admin);
        browse.assertAgainstApiSpec();
        const body = (browse.body() as SearchBody).data;
        assert.equal(body.mode, "browse");
        assert.deepEqual(
            body.results.map((target) => target.link),
            [{ v: 1, kind: "category", id: Number(child.id) }],
        );
        assert.deepEqual(
            body.trail.map((target) => target.label),
            ["کالای دیجیتال"],
        );
    });

    test("never shows another shop's rows (search, resolve, tree)", async ({ client, assert }) => {
        const foreign = await foreignProduct("محصول فروشگاه دیگر");
        const search = (
            await client.get("/api/v1/admin/links/search").qs({ q: "فروشگاه دیگر" }).loginAs(admin)
        ).body() as SearchBody;
        assert.lengthOf(search.data.results, 0);
        const resolved = await client
            .get("/api/v1/admin/links/resolve")
            .qs({ refs: `product:${foreign}` })
            .loginAs(admin);
        resolved.assertStatus(200);
        assert.lengthOf((resolved.body() as ResolveBody).data.targets, 0);
        const lookup = (
            await client
                .get("/api/v1/admin/links/resolve")
                .qs({ path: `/product/foreign-${foreign}` })
                .loginAs(admin)
        ).body() as ResolveBody;
        assert.deepEqual(lookup.data.paths[0]!.link, { v: 1, kind: "path", href: `/product/foreign-${foreign}` });
        assert.isNull(lookup.data.paths[0]!.target);
    });

    test("resolves ids for chips, looks up pasted slug paths, skips unknown ids and refuses unsafe input", async ({
        client,
        assert,
    }) => {
        const category = await createCategory({ fa: { name: "کفش", slug: "کفش" }, en: { name: "Shoes", slug: "shoes" } });
        const draft = await createProduct({ fa: { name: "پیش‌نویس" }, en: { name: "Draft" }, status: "draft" });
        const res = await client
            .get("/api/v1/admin/links/resolve")
            .qs({
                refs: `category:${category.id},product:${draft.id},product:99999999`,
                path: ["/en/category/shoes", "javascript:alert(1)", "/deals"],
            })
            .loginAs(admin)
            .header("Accept-Language", "en");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const { targets, paths } = (res.body() as ResolveBody).data;
        assert.deepEqual(
            targets.map((target) => [target.key, target.label, target.published]),
            [
                [`category:${category.id}`, "Shoes", true],
                [`product:${draft.id}`, "Draft", false],
            ],
        );
        assert.deepEqual(paths[0]!.link, { v: 1, kind: "category", id: Number(category.id) });
        assert.equal(paths[0]!.target?.label, "Shoes");
        assert.isNull(paths[1]!.link);
        assert.deepEqual(paths[2]!.link, { v: 1, kind: "deals" });

        (await client.get("/api/v1/admin/links/resolve").qs({ refs: "category:1;drop" }).loginAs(admin)).assertStatus(422);
        (await client.get("/api/v1/admin/links/search").qs({ limit: 500 }).loginAs(admin)).assertStatus(422);
    });

    test("content pages: search and suggest skip the trash; resolve keeps trashed pages as unpublished; slugs look up", async ({
        client,
        assert,
    }) => {
        const insertPage = async (slug: string, title: string, options: { live?: boolean; trashed?: boolean } = {}) => {
            const [page] = (await db
                .table("shop_pages")
                .insert({
                    tenant_id: TEST_TENANT_ID,
                    slug,
                    visible: options.live === true,
                    template_key: "bazaar",
                    draft: JSON.stringify({}),
                    draft_hash: "0".repeat(64),
                    deleted_at: options.trashed ? DateTime.utc().toSQL() : null,
                })
                .returning(["id"])) as Array<{ id: number }>;
            const id = Number(page!.id);
            await db.table("shop_page_slugs").insert({ tenant_id: TEST_TENANT_ID, page_id: id, slug });
            await db.table("shop_page_translations").insert({ tenant_id: TEST_TENANT_ID, page_id: id, locale: "fa", title });
            if (options.live) {
                const [version] = (await db
                    .table("shop_page_versions")
                    .insert({
                        tenant_id: TEST_TENANT_ID,
                        page_id: id,
                        number: 1,
                        document: JSON.stringify({}),
                        document_hash: "0".repeat(64),
                    })
                    .returning(["id"])) as Array<{ id: number }>;
                await db.from("shop_pages").where("id", id).update({ published_version_id: version!.id });
            }
            return id;
        };
        const terms = await insertPage("terms", "قوانين و مقررات", { live: true });
        const draft = await insertPage("draft-page", "قوانین پیش‌نویس");
        const trashed = await insertPage("old-terms", "قوانین قدیمی", { trashed: true });
        await db.table("shop_page_slugs").insert({ tenant_id: TEST_TENANT_ID, page_id: terms, slug: "rules" });

        const search = await client.get("/api/v1/admin/links/search").qs({ q: "قوانین", kinds: "shop_page" }).loginAs(admin);
        search.assertStatus(200);
        search.assertAgainstApiSpec();
        const found = (search.body() as SearchBody).data.results;
        assert.sameMembers(
            found.map((target) => target.key),
            [`shop_page:${terms}`, `shop_page:${draft}`],
            "Arabic yeh in the title still matches; the trash is skipped",
        );
        const live = found.find((target) => target.key === `shop_page:${terms}`)!;
        assert.equal(live.path, "/pages/terms");
        assert.isTrue(live.published);
        assert.isFalse(found.find((target) => target.key === `shop_page:${draft}`)!.published);

        const suggest = await client.get("/api/v1/admin/links/search").qs({ kinds: "shop_page" }).loginAs(admin);
        assert.notInclude(
            (suggest.body() as SearchBody).data.results.map((target) => target.key),
            `shop_page:${trashed}`,
        );

        const resolve = await client
            .get("/api/v1/admin/links/resolve")
            .qs({ refs: `shop_page:${trashed},shop_page:${terms}`, path: ["/pages/rules", "/en/pages/terms"] })
            .loginAs(admin);
        resolve.assertStatus(200);
        resolve.assertAgainstApiSpec();
        const { targets, paths } = (resolve.body() as ResolveBody).data;
        assert.deepEqual(
            targets.map((target) => [target.key, target.published]),
            [
                [`shop_page:${trashed}`, false],
                [`shop_page:${terms}`, true],
            ],
        );
        assert.deepEqual(paths[0]!.link, { v: 1, kind: "shop_page", id: terms }, "an old slug looks up its page");
        assert.deepEqual(paths[1]!.link, { v: 1, kind: "shop_page", id: terms });
    });

    test("blog posts: live titles, unpublished drafts, hidden and trashed posts, old slugs and the blog's own paths", async ({
        client,
        assert,
    }) => {
        const insertPost = async (
            slug: string,
            draftTitle: string,
            options: { liveTitle?: string; visible?: boolean; trashed?: boolean } = {},
        ) => {
            const [post] = (await db
                .table("shop_posts")
                .insert({
                    tenant_id: TEST_TENANT_ID,
                    slug,
                    visible: options.visible ?? options.liveTitle !== undefined,
                    draft: JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }),
                    draft_hash: "0".repeat(64),
                    deleted_at: options.trashed ? DateTime.utc().toSQL() : null,
                })
                .returning(["id"])) as Array<{ id: number }>;
            const id = Number(post!.id);
            await db.table("shop_post_slugs").insert({ tenant_id: TEST_TENANT_ID, post_id: id, slug });
            await db
                .table("shop_post_translations")
                .insert({ tenant_id: TEST_TENANT_ID, post_id: id, locale: "fa", title: draftTitle });
            if (options.liveTitle !== undefined) {
                const [version] = (await db
                    .table("shop_post_versions")
                    .insert({
                        tenant_id: TEST_TENANT_ID,
                        post_id: id,
                        number: 1,
                        document: JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }),
                        document_hash: "0".repeat(64),
                        title_fa: options.liveTitle,
                    })
                    .returning(["id"])) as Array<{ id: number }>;
                await db
                    .from("shop_posts")
                    .where("id", id)
                    .update({ published_version_id: version!.id, published_at: DateTime.utc().toSQL() });
            }
            return id;
        };
        const guide = await insertPost("buying-guide", "راهنمای خرید (ویرایش تازه)", { liveTitle: "راهنمای خريد گوشی" });
        const draft = await insertPost("draft-guide", "راهنمای خرید لپ‌تاپ");
        const hidden = await insertPost("hidden-guide", "راهنمای خرید هدفون", {
            liveTitle: "راهنمای خرید هدفون",
            visible: false,
        });
        const trashed = await insertPost("old-guide", "راهنمای خرید قدیمی", { liveTitle: "راهنمای خرید قدیمی", trashed: true });
        await db.table("shop_post_slugs").insert({ tenant_id: TEST_TENANT_ID, post_id: guide, slug: "phone-guide" });
        const foreign = await insertForeignPost("foreign-guide");

        const search = await client.get("/api/v1/admin/links/search").qs({ q: "راهنمای خرید", kinds: "post" }).loginAs(admin);
        search.assertStatus(200);
        search.assertAgainstApiSpec();
        const found = (search.body() as SearchBody).data.results;
        assert.sameMembers(
            found.map((target) => target.key),
            [`post:${guide}`, `post:${draft}`, `post:${hidden}`],
            "Arabic yeh in the live title still matches; the trash and other shops are skipped",
        );
        const live = found.find((target) => target.key === `post:${guide}`)!;
        assert.equal(live.label, "راهنمای خريد گوشی", "a published post is named by its live title, not its newer draft");
        assert.equal(live.path, "/blog/buying-guide");
        assert.isTrue(live.published);
        assert.deepEqual(live.link, { v: 1, kind: "post", id: guide });
        assert.isFalse(found.find((target) => target.key === `post:${draft}`)!.published, "never published");
        assert.isFalse(found.find((target) => target.key === `post:${hidden}`)!.published, "hidden");
        assert.equal(found.find((target) => target.key === `post:${draft}`)!.label, "راهنمای خرید لپ‌تاپ");

        const byDraftTitle = await client
            .get("/api/v1/admin/links/search")
            .qs({ q: "ویرایش تازه", kinds: "post" })
            .loginAs(admin);
        assert.deepEqual(
            (byDraftTitle.body() as SearchBody).data.results.map((target) => target.key),
            [`post:${guide}`],
            "the draft title finds the post too",
        );

        const suggest = await client.get("/api/v1/admin/links/search").qs({ kinds: "post" }).loginAs(admin);
        suggest.assertStatus(200);
        const suggested = (suggest.body() as SearchBody).data.results.map((target) => target.key);
        assert.include(suggested, `post:${guide}`);
        assert.notInclude(suggested, `post:${trashed}`);
        assert.notInclude(suggested, `post:${foreign}`);

        const resolve = await client
            .get("/api/v1/admin/links/resolve")
            .qs({
                refs: `post:${trashed},post:${guide},post:${foreign}`,
                path: [
                    "/blog/phone-guide",
                    "/en/blog/buying-guide",
                    `/blog/${guide}`,
                    "/blog/page",
                    "/blog",
                    "/blog/foreign-guide",
                ],
            })
            .loginAs(admin);
        resolve.assertStatus(200);
        resolve.assertAgainstApiSpec();
        const { targets, paths } = (resolve.body() as ResolveBody).data;
        assert.deepEqual(
            targets.map((target) => [target.key, target.published]),
            [
                [`post:${trashed}`, false],
                [`post:${guide}`, true],
            ],
            "a trashed post resolves unpublished; another shop's post is not found",
        );
        assert.deepEqual(paths[0]!.link, { v: 1, kind: "post", id: guide }, "an old slug looks up its post");
        assert.deepEqual(paths[1]!.link, { v: 1, kind: "post", id: guide });
        assert.deepEqual(paths[2]!.link, { v: 1, kind: "post", id: guide }, "the stable id path");
        assert.notDeepInclude(paths[3]!.link as object, { kind: "post" }, "the blog's own segment is never a post");
        assert.deepEqual(paths[4]!.link, { v: 1, kind: "page", key: "blog" });
        assert.notDeepInclude((paths[5]!.link ?? {}) as object, { kind: "post" }, "another shop's slug is not found");
    });

    test("blog categories: names in the request locale, the parent as secondary, old slugs and the archive paths", async ({
        client,
        assert,
    }) => {
        const now = DateTime.utc().toSQL()!;
        const insertCategory = async (
            slug: string,
            fa: string,
            options: { en?: string; parentId?: number; position?: number; tenantId?: number } = {},
        ) => {
            const tenantId = options.tenantId ?? TEST_TENANT_ID;
            const conn = db.connection("postgres_admin");
            const [row] = (await conn
                .table("shop_post_categories")
                .insert({
                    tenant_id: tenantId,
                    slug,
                    parent_id: options.parentId ?? null,
                    position: options.position ?? 0,
                    created_at: now,
                    updated_at: now,
                })
                .returning(["id"])) as Array<{ id: number }>;
            const id = Number(row!.id);
            await conn.table("shop_post_category_slugs").insert({ tenant_id: tenantId, category_id: id, slug, created_at: now });
            const names = [{ locale: "fa", name: fa }, ...(options.en ? [{ locale: "en", name: options.en }] : [])];
            for (const { locale, name } of names) {
                await conn.table("shop_post_category_translations").insert({
                    tenant_id: tenantId,
                    category_id: id,
                    locale,
                    name,
                    created_at: now,
                    updated_at: now,
                });
            }
            return id;
        };
        const guides = await insertCategory("راهنمای-خرید", "راهنمای خرید", { en: "Buying guides", position: 1 });
        const phones = await insertCategory("موبایل", "راهنمای خرید موبایل", { parentId: guides });
        const news = await insertCategory("news", "اخبار فروشگاه", { position: 0 });
        await db
            .connection("postgres_admin")
            .table("shop_post_category_slugs")
            .insert({ tenant_id: TEST_TENANT_ID, category_id: phones, slug: "phones", created_at: now });
        const foreign = await insertCategory("foreign-guide", "راهنمای خرید دیگر", { tenantId: OTHER_TENANT_ID });

        const search = await client
            .get("/api/v1/admin/links/search")
            .qs({ q: "راهنماي خريد", kinds: "post_category" })
            .loginAs(admin);
        search.assertStatus(200);
        search.assertAgainstApiSpec();
        const found = (search.body() as SearchBody).data.results;
        assert.sameMembers(
            found.map((target) => target.key),
            [`post_category:${guides}`, `post_category:${phones}`],
            "Arabic letters fold; another shop's category is not found",
        );
        const child = found.find((target) => target.key === `post_category:${phones}`)!;
        assert.equal(child.label, "راهنمای خرید موبایل");
        assert.equal(child.secondary, "راهنمای خرید", "a subcategory names its parent");
        assert.equal(child.path, `/blog/category/${encodeURIComponent("موبایل")}`);
        assert.isTrue(child.published, "every category has an archive, even an empty one");
        assert.deepEqual(child.link, { v: 1, kind: "post_category", id: phones });

        const english = await client
            .get("/api/v1/admin/links/search")
            .qs({ q: "راهنمای خرید", kinds: "post_category" })
            .header("Accept-Language", "en")
            .loginAs(admin);
        const labels = Object.fromEntries(
            (english.body() as SearchBody).data.results.map((target) => [target.key, target.label]),
        );
        assert.equal(labels[`post_category:${guides}`], "Buying guides");
        assert.equal(labels[`post_category:${phones}`], "راهنمای خرید موبایل", "no English name: the Persian one");

        const suggest = await client.get("/api/v1/admin/links/search").qs({ kinds: "post_category" }).loginAs(admin);
        suggest.assertStatus(200);
        assert.deepEqual(
            (suggest.body() as SearchBody).data.results.map((target) => target.key).slice(0, 2),
            [`post_category:${news}`, `post_category:${guides}`],
            "top-level categories first, in the merchant's order",
        );

        const resolve = await client
            .get("/api/v1/admin/links/resolve")
            .qs({
                refs: `post_category:${phones},post_category:${foreign}`,
                path: [
                    "/blog/category/phones",
                    `/en/blog/category/${encodeURIComponent("راهنمای-خرید")}`,
                    `/blog/category/${news}`,
                    "/blog/category/news/page/2",
                    "/blog/category/foreign-guide",
                ],
            })
            .loginAs(admin);
        resolve.assertStatus(200);
        resolve.assertAgainstApiSpec();
        const { targets, paths } = (resolve.body() as ResolveBody).data;
        assert.deepEqual(
            targets.map((target) => target.key),
            [`post_category:${phones}`],
            "another shop's category is not found",
        );
        assert.deepEqual(paths[0]!.link, { v: 1, kind: "post_category", id: phones }, "an old slug looks up its category");
        assert.deepEqual(paths[1]!.link, { v: 1, kind: "post_category", id: guides });
        assert.deepEqual(paths[2]!.link, { v: 1, kind: "post_category", id: news }, "the stable id path");
        assert.notDeepInclude((paths[3]!.link ?? {}) as object, { kind: "post_category" }, "a later page is not the category");
        assert.notDeepInclude((paths[4]!.link ?? {}) as object, { kind: "post_category" }, "another shop's slug is not found");
    });
});

test.group("Link picker: Composer validation + rendering", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await cache.clear();
        await ensureOtherTenant();
        await useTemplate("bazaar");
        return async () => {
            await dropForeign();
            await cleanup();
        };
    });
    group.teardown(async () => {
        await useTemplate("default");
        await dropOtherTenant();
    });

    /** One editor tab per test (the lock belongs to it); each call saves the hero with one slide link. */
    async function linkWriter(client: Parameters<typeof startSession>[0]) {
        const editor = tab(client, await startSession(client, await createOwner()));
        const image = await createImage("art");
        (await editor.post("/api/v1/composer/lock")).assertStatus(200);
        return async (link: unknown) => {
            const { document, revision } = await loadDraft(editor);
            const hero = homeMain(document)[0]!;
            hero.settings = {
                ...hero.settings,
                source: null,
                slides: [{ id: "sl_link1", image: { media_id: Number(image.id) }, link, alt: { fa: "بنر" } }],
            };
            return { res: await editor.put("/api/v1/composer/design", { base_revision: revision, document }) };
        };
    }

    const issueCodes = (body: unknown) =>
        ((body as { errors?: { issues?: { code: string }[] }[] }).errors ?? []).flatMap((error) =>
            (error.issues ?? []).map((issue) => issue.code),
        );

    test("the editor searches through its own session", async ({ client, assert }) => {
        await createCategory({ fa: { name: "گوشی", slug: "phone" }, en: { name: "Phone", slug: "phone" } });
        (await client.get("/api/v1/composer/links/search")).assertStatus(401);
        const editor = tab(client, await startSession(client, await createOwner()));
        const res = await editor.get("/api/v1/composer/links/search?q=%DA%AF%D9%88%D8%B4%DB%8C");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal((res.body() as SearchBody).data.results[0]!.kind, "category");
    });

    test("accepts the shop's own targets, refuses another shop's and unknown ids", async ({ client, assert }) => {
        const own = await createProduct({ fa: { name: "گوشی" }, en: { name: "Phone" } });
        const withSlideLink = await linkWriter(client);
        const saved = await withSlideLink({ kind: "product", id: Number(own.id) });
        saved.res.assertStatus(200);
        const stored = (saved.res.body() as { data: { document: DesignDocument } }).data.document;
        assert.deepEqual((homeMain(stored)[0]!.settings.slides as { link: unknown }[])[0]!.link, {
            v: 1,
            kind: "product",
            id: Number(own.id),
        });

        const foreign = await foreignProduct("دیگری");
        const refused = await withSlideLink({ kind: "product", id: foreign });
        refused.res.assertStatus(422);
        assert.include(issueCodes(refused.res.body()), "link_not_found");

        const unknown = await withSlideLink({ kind: "category", id: 99999999 });
        unknown.res.assertStatus(422);
        assert.include(issueCodes(unknown.res.body()), "link_not_found");
    });

    test("refuses script and protocol-relative links in every spelling", async ({ client, assert }) => {
        const withSlideLink = await linkWriter(client);
        for (const link of [
            "javascript:alert(1)",
            { kind: "url", href: "javascript:alert(1)" },
            { kind: "path", href: "//evil.com" },
            { kind: "url", href: "data:text/html,x" },
        ]) {
            const { res } = await withSlideLink(link);
            res.assertStatus(422);
            assert.include(issueCodes(res.body()), "link_invalid", JSON.stringify(link));
        }
    });

    test("reads a legacy string link into a structured one and warns on unpublished targets", async ({ client, assert }) => {
        const category = await createCategory({ fa: { name: "کتاب", slug: "book" }, en: { name: "Books", slug: "books" } });
        const withSlideLink = await linkWriter(client);
        const legacy = await withSlideLink(`/category/${category.id}`);
        legacy.res.assertStatus(200);
        const stored = (legacy.res.body() as { data: { document: DesignDocument } }).data.document;
        assert.deepEqual((homeMain(stored)[0]!.settings.slides as { link: unknown }[])[0]!.link, {
            v: 1,
            kind: "category",
            id: Number(category.id),
        });

        const draft = await createProduct({ fa: { name: "پیش‌نویس" }, en: { name: "Draft" }, status: "draft" });
        const warned = await withSlideLink({ kind: "product", id: Number(draft.id) });
        warned.res.assertStatus(200);
        const warnings = (warned.res.body() as { data: { warnings: { code: string }[] } }).data.warnings.map(
            (issue) => issue.code,
        );
        assert.include(warnings, "link_unpublished");
    });
});
