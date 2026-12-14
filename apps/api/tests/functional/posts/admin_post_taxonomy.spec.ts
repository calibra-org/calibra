import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import type User from "#models/user";
import {
    createCustomer,
    createForeignImage,
    createImage,
    dropOtherTenant,
    ensureOtherTenant,
    OTHER_TENANT_ID,
    useTemplate,
} from "#tests/helpers/composer";
import { createMember } from "#tests/helpers/members";
import { errorCode } from "#tests/helpers/pages";
import {
    createPostApi,
    insertPostCategory,
    insertPostTag,
    markPostPublished,
    markPostScheduled,
    setPostDraft,
} from "#tests/helpers/posts";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Admin post taxonomy (blog spec §3.2.2, §3.4, §3.16): the category tree (create with depth and cap,
 * meta PATCH with slug history and no-op detection, drag-and-drop reorder with depth / cycle /
 * mismatch checks, delete that lifts children and refuses referenced categories) and tags (folded
 * dedupe, search, rename, merge, delete), staff access and tenant isolation.
 */

interface CategoryBody {
    id: number;
    parent_id: number | null;
    position: number;
    depth: number;
    slug: string;
    url_path: string;
    old_slugs: string[];
    name: { fa: string; en?: string };
    description: { fa: string | null; en: string | null };
    seo: Record<"fa" | "en", { title: string | null; description: string | null }>;
    cover_media_id: number | null;
    cover_url: string | null;
    noindex: boolean;
    post_count: number;
}

interface TagBody {
    id: number;
    slug: string;
    url_path: string;
    name: { fa: string; en?: string };
    post_count: number;
}

/** The `rule` of the shared reorder errors (their `code` is the generic `E_BUSINESS_RULE`). */
const ruleOf = (body: unknown) => (body as { errors: Array<{ rule?: string }> }).errors[0]?.rule;
const one = <T>(body: unknown) => (body as { data: T }).data;
const tree = (body: unknown) => (body as { data: CategoryBody[] }).data;

const send = (client: ApiClient, user: User, method: "post" | "patch", url: string, body: object = {}) =>
    client[method](url)
        .loginAs(user)
        .json(body as never);
const get = (client: ApiClient, user: User, url: string) => client.get(url).loginAs(user);
const del = (client: ApiClient, user: User, url: string) => client.delete(url).loginAs(user);

const staffMember = () => createMember({ role: "staff", displayName: "نویسنده" });

async function auditCount(action: string): Promise<number> {
    const rows = await db.from("admin_audit_log").where("action", action).count("* as total");
    return Number(rows[0]!.total);
}

async function createCategory(client: ApiClient, user: User, body: object): Promise<CategoryBody> {
    const res = await send(client, user, "post", "/api/v1/admin/post-categories", body);
    res.assertStatus(201);
    return one<CategoryBody>(res.body());
}

async function createTag(client: ApiClient, user: User, body: object): Promise<TagBody> {
    const res = await send(client, user, "post", "/api/v1/admin/post-tags", body);
    res.assertStatus(201);
    return one<TagBody>(res.body());
}

/** Links a post to a tag past the API. */
async function linkTag(postId: number, tagId: number): Promise<void> {
    await db
        .connection("postgres_admin")
        .table("shop_post_tag_links")
        .insert({ tenant_id: TEST_TENANT_ID, post_id: postId, tag_id: tagId });
}

test.group("Admin post taxonomy", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await ensureOtherTenant();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
        await dropOtherTenant();
    });

    test("members only: 401 without a token or for a shopper, 404 for another shop's member", async ({ client }) => {
        for (const url of ["/api/v1/admin/post-categories", "/api/v1/admin/post-tags"]) {
            (await client.get(url)).assertStatus(401);
            const shopper = await createCustomer();
            (await get(client, shopper, url)).assertStatus(401);
            const foreign = await createMember({ role: "owner", tenantId: OTHER_TENANT_ID });
            (await get(client, foreign, url)).assertStatus(404);
        }
    });

    test("staff create categories: slug from the name, appended last, at most three levels", async ({ client, assert }) => {
        const staff = await staffMember();
        const news = await createCategory(client, staff, { name: { fa: "اخبار فروشگاه" } });
        assert.equal(news.slug, "اخبار-فروشگاه");
        assert.equal(news.url_path, `/blog/category/${encodeURIComponent("اخبار-فروشگاه")}`);
        assert.deepEqual([news.parent_id, news.position, news.depth], [null, 0, 1]);
        const guides = await createCategory(client, staff, { name: { fa: "راهنما", en: "Guides" }, slug: "guides" });
        assert.equal(guides.position, 1);
        assert.deepEqual(guides.name, { fa: "راهنما", en: "Guides" });

        const child = await createCategory(client, staff, { name: { fa: "گوشی" }, parent_id: guides.id });
        const grandchild = await createCategory(client, staff, { name: { fa: "اندروید" }, parent_id: child.id });
        assert.equal(grandchild.depth, 3);
        const tooDeep = await send(client, staff, "post", "/api/v1/admin/post-categories", {
            name: { fa: "سامسونگ" },
            parent_id: grandchild.id,
        });
        tooDeep.assertStatus(422);
        assert.equal(errorCode(tooDeep.body()), "E_POST_CATEGORY_DEPTH");

        const taken = await send(client, staff, "post", "/api/v1/admin/post-categories", { name: { fa: "x" }, slug: "guides" });
        taken.assertStatus(422);
        assert.equal(errorCode(taken.body()), "E_POST_CATEGORY_SLUG_TAKEN");
        const twin = await createCategory(client, staff, { name: { fa: "راهنما" } });
        assert.equal(twin.slug, "راهنما");
        const again = await createCategory(client, staff, { name: { fa: "راهنما" } });
        assert.equal(again.slug, "راهنما-2");

        const html = await send(client, staff, "post", "/api/v1/admin/post-categories", { name: { fa: "<b>x</b>" } });
        html.assertStatus(422);
        assert.equal(errorCode(html.body()), "text_html");
        const foreignParent = await insertPostCategory("foreign", OTHER_TENANT_ID);
        const orphan = await send(client, staff, "post", "/api/v1/admin/post-categories", {
            name: { fa: "یتیم" },
            parent_id: foreignParent,
        });
        orphan.assertStatus(422);
        assert.equal(errorCode(orphan.body()), "E_POST_CATEGORY_NOT_FOUND");
        const foreignCover = await send(client, staff, "post", "/api/v1/admin/post-categories", {
            name: { fa: "جلد" },
            cover_media_id: await createForeignImage(),
        });
        foreignCover.assertStatus(422);
        assert.equal(errorCode(foreignCover.body()), "E_POST_MEDIA_NOT_FOUND");
        assert.equal(await auditCount("post_categories.create"), 6);
    });

    test("the category cap refuses the 201st", async ({ client, assert }) => {
        const now = DateTime.utc().toSQL()!;
        await db
            .connection("postgres_admin")
            .table("shop_post_categories")
            .insert(
                Array.from({ length: 200 }, (_, i) => ({
                    tenant_id: TEST_TENANT_ID,
                    slug: `c-${i}`,
                    created_at: now,
                    updated_at: now,
                })),
            );
        const owner = await createMember({ role: "owner" });
        const res = await send(client, owner, "post", "/api/v1/admin/post-categories", { name: { fa: "زیادی" } });
        res.assertStatus(422);
        assert.equal(errorCode(res.body()), "E_POST_CATEGORY_LIMIT");
    });

    test("the tree lists depth-first with post counts outside the trash and the limits", async ({ client, assert }) => {
        const staff = await staffMember();
        const a = await createCategory(client, staff, { name: { fa: "الف" }, slug: "a" });
        const b = await createCategory(client, staff, { name: { fa: "ب" }, slug: "b" });
        const a1 = await createCategory(client, staff, { name: { fa: "الف یک" }, slug: "a1", parent_id: a.id });
        const live = await createPostApi(client, staff, { title: { fa: "یک" }, category_ids: [a1.id] });
        const trashed = await createPostApi(client, staff, { title: { fa: "دو" }, category_ids: [a1.id, b.id] });
        await db
            .connection("postgres_admin")
            .from("shop_posts")
            .where("id", trashed.id)
            .update({ deleted_at: DateTime.utc().toSQL() });
        assert.isAbove(live.id, 0);

        const res = await get(client, staff, "/api/v1/admin/post-categories");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const rows = tree(res.body());
        assert.deepEqual(
            rows.map((row) => [row.slug, row.depth, row.post_count]),
            [
                ["a", 1, 0],
                ["a1", 2, 1],
                ["b", 1, 0],
            ],
        );
        assert.deepEqual((res.body() as { meta: unknown }).meta, { total: 3, max_categories: 200, max_depth: 3 });
    });

    test("PATCH: names, SEO, cover and a slug rename with history; same values write nothing", async ({ client, assert }) => {
        const staff = await staffMember();
        const cover = await createImage("category-cover");
        const category = await createCategory(client, staff, { name: { fa: "اخبار" }, slug: "news" });
        const other = await createCategory(client, staff, { name: { fa: "دیگر" }, slug: "other" });

        const res = await send(client, staff, "patch", `/api/v1/admin/post-categories/${category.id}`, {
            name: { fa: "خبرها", en: "News" },
            slug: "updates",
            description: { fa: "تازه‌ها", en: "Fresh" },
            seo: { fa: { title: "خبرهای فروشگاه" } },
            cover_media_id: cover.id,
            noindex: true,
        });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = one<CategoryBody>(res.body());
        assert.deepEqual(body.name, { fa: "خبرها", en: "News" });
        assert.equal(body.slug, "updates");
        assert.deepEqual(body.old_slugs, ["news"]);
        assert.deepEqual(body.description, { fa: "تازه‌ها", en: "Fresh" });
        assert.equal(body.seo.fa.title, "خبرهای فروشگاه");
        assert.equal(body.cover_media_id, Number(cover.id));
        assert.isString(body.cover_url);
        assert.isTrue(body.noindex);
        assert.equal(await auditCount("post_categories.update"), 1);

        const same = await send(client, staff, "patch", `/api/v1/admin/post-categories/${category.id}`, {
            name: { fa: "خبرها", en: "News" },
            slug: "updates",
            noindex: true,
            cover_media_id: cover.id,
        });
        same.assertStatus(200);
        assert.equal(await auditCount("post_categories.update"), 1);
        assert.equal(
            (same.body() as { data: { updated_at: string } }).data.updated_at,
            (res.body() as { data: { updated_at: string } }).data.updated_at,
        );

        const stolen = await send(client, staff, "patch", `/api/v1/admin/post-categories/${other.id}`, { slug: "news" });
        stolen.assertStatus(422);
        assert.equal(errorCode(stolen.body()), "E_POST_CATEGORY_SLUG_TAKEN");
        const back = await send(client, staff, "patch", `/api/v1/admin/post-categories/${category.id}`, { slug: "news" });
        back.assertStatus(200);
        assert.deepEqual(one<CategoryBody>(back.body()).old_slugs, ["updates"]);

        const dropEn = await send(client, staff, "patch", `/api/v1/admin/post-categories/${category.id}`, { name: { en: "" } });
        const dropped = one<CategoryBody>(dropEn.body());
        assert.deepEqual(dropped.name, { fa: "خبرها" });
        assert.deepEqual(dropped.description, { fa: "تازه‌ها", en: null });

        const invalid = await send(client, staff, "patch", `/api/v1/admin/post-categories/${category.id}`, { slug: "123" });
        assert.equal(errorCode(invalid.body()), "E_POST_CATEGORY_SLUG_INVALID");
        const foreign = await insertPostCategory("foreign", OTHER_TENANT_ID);
        (await send(client, staff, "patch", `/api/v1/admin/post-categories/${foreign}`, { noindex: true })).assertStatus(404);
    });

    test("reorder: siblings, a move to another parent, depth, cycles and mismatches", async ({ client, assert }) => {
        const staff = await staffMember();
        const a = await createCategory(client, staff, { name: { fa: "الف" }, slug: "a" });
        const b = await createCategory(client, staff, { name: { fa: "ب" }, slug: "b" });
        const c = await createCategory(client, staff, { name: { fa: "پ" }, slug: "c" });
        const b1 = await createCategory(client, staff, { name: { fa: "ب یک" }, slug: "b1", parent_id: b.id });
        const b2 = await createCategory(client, staff, { name: { fa: "ب دو" }, slug: "b2", parent_id: b1.id });
        const url = "/api/v1/admin/post-categories/reorder";

        const roots = await send(client, staff, "post", url, { parent_id: null, ids: [c.id, a.id, b.id] });
        roots.assertStatus(200);
        roots.assertAgainstApiSpec();
        assert.deepEqual(
            tree(roots.body()).map((row) => row.slug),
            ["c", "a", "b", "b1", "b2"],
        );
        assert.equal(await auditCount("post_categories.reorder"), 1);
        (await send(client, staff, "post", url, { parent_id: null, ids: [c.id, a.id, b.id] })).assertStatus(200);
        assert.equal(await auditCount("post_categories.reorder"), 1);

        const moved = await send(client, staff, "post", url, { parent_id: a.id, ids: [b.id] });
        moved.assertStatus(422);
        assert.equal(errorCode(moved.body()), "E_POST_CATEGORY_DEPTH");
        const cycle = await send(client, staff, "post", url, { parent_id: b2.id, ids: [b.id] });
        cycle.assertStatus(422);
        assert.equal(errorCode(cycle.body()), "E_POST_CATEGORY_CYCLE");
        const missing = await send(client, staff, "post", url, { parent_id: null, ids: [c.id, a.id] });
        missing.assertStatus(422);
        assert.equal(ruleOf(missing.body()), "reorder.mismatch");
        const foreign = await insertPostCategory("foreign", OTHER_TENANT_ID);
        const alien = await send(client, staff, "post", url, { parent_id: null, ids: [c.id, a.id, b.id, foreign] });
        alien.assertStatus(422);
        assert.equal(ruleOf(alien.body()), "reorder.mismatch");

        const reparent = await send(client, staff, "post", url, { parent_id: a.id, ids: [b2.id] });
        reparent.assertStatus(200);
        const rows = tree(reparent.body());
        const placed = rows.find((row) => row.id === b2.id)!;
        assert.deepEqual([placed.parent_id, placed.position, placed.depth], [a.id, 0, 2]);
        assert.equal(rows.find((row) => row.id === b1.id)!.parent_id, b.id);
    });

    test("two concurrent drops that would form a cycle: one wins, the other is refused", async ({ client, assert }) => {
        const staff = await staffMember();
        const x = await createCategory(client, staff, { name: { fa: "ایکس" }, slug: "x" });
        const y = await createCategory(client, staff, { name: { fa: "ایگرگ" }, slug: "y" });
        const url = "/api/v1/admin/post-categories/reorder";
        for (let round = 0; round < 3; round += 1) {
            const [first, second] = await Promise.all([
                send(client, staff, "post", url, { parent_id: x.id, ids: [y.id] }),
                send(client, staff, "post", url, { parent_id: y.id, ids: [x.id] }),
            ]);
            assert.sameMembers([first.status(), second.status()], [200, 422], `round ${round}`);
            const rows = await db.from("shop_post_categories").whereIn("id", [x.id, y.id]).select("id", "parent_id");
            assert.lengthOf(
                rows.filter((row) => row.parent_id === null),
                1,
                "exactly one root remains, so the tree has no cycle",
            );
            await db
                .connection("postgres_admin")
                .from("shop_post_categories")
                .whereIn("id", [x.id, y.id])
                .update({ parent_id: null });
        }
    });

    test("delete lifts the children into its place, posts lose it and fall back to another primary", async ({
        client,
        assert,
    }) => {
        const staff = await staffMember();
        const a = await createCategory(client, staff, { name: { fa: "الف" }, slug: "a" });
        const b = await createCategory(client, staff, { name: { fa: "ب" }, slug: "b" });
        const c = await createCategory(client, staff, { name: { fa: "پ" }, slug: "c" });
        const b1 = await createCategory(client, staff, { name: { fa: "ب یک" }, slug: "b1", parent_id: b.id });
        const b2 = await createCategory(client, staff, { name: { fa: "ب دو" }, slug: "b2", parent_id: b.id });
        const post = await createPostApi(client, staff, { title: { fa: "نوشته" }, category_ids: [b.id, c.id] });
        assert.equal(post.primary_category_id, b.id);

        (await del(client, staff, `/api/v1/admin/post-categories/${b.id}`)).assertStatus(204);
        const rows = tree((await get(client, staff, "/api/v1/admin/post-categories")).body());
        assert.deepEqual(
            rows.map((row) => [row.slug, row.parent_id, row.position]),
            [
                ["a", null, 0],
                ["b1", null, 1],
                ["b2", null, 2],
                ["c", null, 3],
            ],
        );
        assert.deepEqual(
            [b1.id, b2.id].sort(),
            rows
                .filter((row) => row.slug.startsWith("b"))
                .map((row) => row.id)
                .sort(),
        );
        const after = one<{ primary_category_id: number | null; category_ids: number[] }>(
            (await get(client, staff, `/api/v1/admin/posts/${post.id}`)).body(),
        );
        assert.equal(after.primary_category_id, c.id);
        assert.deepEqual(after.category_ids, [c.id]);
        assert.equal(await auditCount("post_categories.delete"), 1);
        assert.isAbove(a.id, 0);
    });

    test("delete is refused while a link points at the category", async ({ client, assert }) => {
        const staff = await staffMember();
        const category = await createCategory(client, staff, { name: { fa: "پیوندی" }, slug: "linked" });
        const post = await createPostApi(client, staff, { title: { fa: "ارجاع" } });
        await setPostDraft(post.id, {
            type: "doc",
            content: [
                {
                    type: "paragraph",
                    content: [
                        {
                            type: "text",
                            text: "دسته",
                            marks: [{ type: "link", attrs: { link: { kind: "post_category", id: category.id } } }],
                        },
                    ],
                },
            ],
        });
        const res = await del(client, staff, `/api/v1/admin/post-categories/${category.id}`);
        res.assertStatus(409);
        assert.equal(errorCode(res.body()), "E_POST_CATEGORY_REFERENCED");
        const references = (res.body() as { errors: Array<{ references: Array<{ surface: string; post_id: number }> }> })
            .errors[0]!.references;
        assert.deepEqual(
            references.map((ref) => [ref.surface, ref.post_id]),
            [["post_draft", post.id]],
        );
    });

    test("tags: create is idempotent on the folded name, search folds Arabic letters, counts skip the trash", async ({
        client,
        assert,
    }) => {
        const staff = await staffMember();
        const book = await createTag(client, staff, { name: { fa: "کتاب خوب" } });
        assert.equal(book.slug, "کتاب-خوب");
        assert.equal(book.url_path, `/blog/tag/${encodeURIComponent("کتاب-خوب")}`);
        const twin = await send(client, staff, "post", "/api/v1/admin/post-tags", { name: { fa: "  كتاب   خوب " } });
        twin.assertStatus(200);
        twin.assertAgainstApiSpec();
        assert.equal(one<TagBody>(twin.body()).id, book.id);
        assert.equal(await auditCount("post_tags.create"), 1);

        const phone = await createTag(client, staff, { name: { fa: "گوشی", en: "Phones" }, slug: "phones" });
        const live = await createPostApi(client, staff, { title: { fa: "یک" }, tag_ids: [phone.id] });
        const gone = await createPostApi(client, staff, { title: { fa: "دو" }, tag_ids: [phone.id, book.id] });
        await db
            .connection("postgres_admin")
            .from("shop_posts")
            .where("id", gone.id)
            .update({ deleted_at: DateTime.utc().toSQL() });
        assert.isAbove(live.id, 0);

        const list = await get(client, staff, "/api/v1/admin/post-tags");
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        const rows = (list.body() as { data: TagBody[] }).data;
        assert.deepEqual(
            rows.map((row) => [row.name.fa, row.post_count]),
            [
                ["کتاب خوب", 0],
                ["گوشی", 1],
            ],
        );
        const search = await get(client, staff, `/api/v1/admin/post-tags?q=${encodeURIComponent("كتاب")}`);
        assert.deepEqual(
            (search.body() as { data: TagBody[] }).data.map((row) => row.id),
            [book.id],
        );
        const english = await get(client, staff, "/api/v1/admin/post-tags?q=phone");
        assert.deepEqual(
            (english.body() as { data: TagBody[] }).data.map((row) => row.id),
            [phone.id],
        );
        const byCount = await get(client, staff, "/api/v1/admin/post-tags?sort[]=post_count:desc");
        assert.equal((byCount.body() as { data: TagBody[] }).data[0]!.id, phone.id);
    });

    test("the tag cap refuses the 1001st", async ({ client, assert }) => {
        const now = DateTime.utc().toSQL()!;
        await db
            .connection("postgres_admin")
            .table("shop_post_tags")
            .insert(
                Array.from({ length: 1000 }, (_, i) => ({
                    tenant_id: TEST_TENANT_ID,
                    slug: `t-${i}`,
                    created_at: now,
                    updated_at: now,
                })),
            );
        const owner = await createMember({ role: "owner" });
        const res = await send(client, owner, "post", "/api/v1/admin/post-tags", { name: { fa: "تازه" } });
        res.assertStatus(422);
        assert.equal(errorCode(res.body()), "E_POST_TAG_LIMIT");
    });

    test("tags: rename, slug change, a folded twin name refused, same values write nothing, delete", async ({
        client,
        assert,
    }) => {
        const staff = await staffMember();
        const book = await createTag(client, staff, { name: { fa: "کتاب" }, slug: "book" });
        const pen = await createTag(client, staff, { name: { fa: "قلم" }, slug: "pen" });

        const res = await send(client, staff, "patch", `/api/v1/admin/post-tags/${pen.id}`, {
            name: { fa: "خودکار", en: "Pen" },
            slug: "ballpoint",
        });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(one<TagBody>(res.body()).name, { fa: "خودکار", en: "Pen" });
        assert.equal(one<TagBody>(res.body()).slug, "ballpoint");
        assert.equal(await auditCount("post_tags.update"), 1);
        (await send(client, staff, "patch", `/api/v1/admin/post-tags/${pen.id}`, { name: { fa: "خودکار" } })).assertStatus(200);
        assert.equal(await auditCount("post_tags.update"), 1);

        const twin = await send(client, staff, "patch", `/api/v1/admin/post-tags/${pen.id}`, { name: { fa: "كتاب" } });
        twin.assertStatus(422);
        assert.equal(errorCode(twin.body()), "E_POST_TAG_NAME_TAKEN");
        const slug = await send(client, staff, "patch", `/api/v1/admin/post-tags/${pen.id}`, { slug: "book" });
        assert.equal(errorCode(slug.body()), "E_POST_TAG_SLUG_TAKEN");

        const post = await createPostApi(client, staff, { title: { fa: "نوشته" }, tag_ids: [book.id] });
        (await del(client, staff, `/api/v1/admin/post-tags/${book.id}`)).assertStatus(204);
        const after = one<{ tag_ids: number[] }>((await get(client, staff, `/api/v1/admin/posts/${post.id}`)).body());
        assert.deepEqual(after.tag_ids, []);
        assert.equal(await auditCount("post_tags.delete"), 1);
        (await del(client, staff, `/api/v1/admin/post-tags/${book.id}`)).assertStatus(404);
    });

    test("merge moves every post to the target once and deletes the source", async ({ client, assert }) => {
        const staff = await staffMember();
        const phone = await createTag(client, staff, { name: { fa: "موبایل" }, slug: "mobile" });
        const mobile = await createTag(client, staff, { name: { fa: "گوشی" }, slug: "phone" });
        const both = await createPostApi(client, staff, { title: { fa: "هر دو" }, tag_ids: [phone.id, mobile.id] });
        const only = await createPostApi(client, staff, { title: { fa: "یکی" }, tag_ids: [phone.id] });

        const self = await send(client, staff, "post", `/api/v1/admin/post-tags/${phone.id}/merge`, { into_id: phone.id });
        self.assertStatus(422);
        assert.equal(errorCode(self.body()), "E_POST_TAG_MERGE_SELF");
        const foreign = await insertPostTag("foreign", OTHER_TENANT_ID);
        const alien = await send(client, staff, "post", `/api/v1/admin/post-tags/${phone.id}/merge`, { into_id: foreign });
        alien.assertStatus(422);
        assert.equal(errorCode(alien.body()), "E_POST_TAG_NOT_FOUND");

        const res = await send(client, staff, "post", `/api/v1/admin/post-tags/${phone.id}/merge`, { into_id: mobile.id });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(one<TagBody>(res.body()).post_count, 2);
        for (const id of [both.id, only.id]) {
            const post = one<{ tag_ids: number[] }>((await get(client, staff, `/api/v1/admin/posts/${id}`)).body());
            assert.deepEqual(post.tag_ids, [mobile.id]);
        }
        (await send(client, staff, "patch", `/api/v1/admin/post-tags/${phone.id}`, { slug: "x" })).assertStatus(404);
        assert.equal(await auditCount("post_tags.merge"), 1);
    });

    test("deleting or merging away a term on a live or scheduled post needs posts.publish; a draft-only term does not", async ({
        client,
        assert,
    }) => {
        const staff = await staffMember();
        const admin = await createMember({ role: "admin", displayName: "مدیر" });
        const liveTag = await createTag(client, staff, { name: { fa: "زنده" }, slug: "live" });
        const soonTag = await createTag(client, staff, { name: { fa: "به‌زودی" }, slug: "soon" });
        const draftTag = await createTag(client, staff, { name: { fa: "پیش‌نویس" }, slug: "draft" });
        const into = await createTag(client, staff, { name: { fa: "مقصد" }, slug: "into" });
        const liveCategory = await createCategory(client, staff, { name: { fa: "زنده" }, slug: "live-cat" });
        const live = await createPostApi(client, staff, {
            title: { fa: "منتشرشده" },
            tag_ids: [liveTag.id],
            category_ids: [liveCategory.id],
        });
        await markPostPublished(live.id);
        const soon = await createPostApi(client, staff, { title: { fa: "زمان‌بندی" }, tag_ids: [soonTag.id] });
        await markPostScheduled(soon.id);
        await createPostApi(client, staff, { title: { fa: "پیش‌نویس" }, tag_ids: [draftTag.id] });

        const refusals = [
            await del(client, staff, `/api/v1/admin/post-tags/${liveTag.id}`),
            await send(client, staff, "post", `/api/v1/admin/post-tags/${liveTag.id}/merge`, { into_id: into.id }),
            await del(client, staff, `/api/v1/admin/post-tags/${soonTag.id}`),
            await del(client, staff, `/api/v1/admin/post-categories/${liveCategory.id}`),
        ];
        for (const res of refusals) {
            res.assertStatus(403);
            assert.equal(errorCode(res.body()), "E_FORBIDDEN_CAPABILITY");
        }
        const kept = one<{ tag_ids: number[] }>((await get(client, admin, `/api/v1/admin/posts/${live.id}`)).body());
        assert.deepEqual(kept.tag_ids, [liveTag.id], "a refused staff request leaves the live post's tag");

        (await del(client, staff, `/api/v1/admin/post-tags/${draftTag.id}`)).assertStatus(204);
        (await send(client, staff, "patch", `/api/v1/admin/post-tags/${liveTag.id}`, { name: { fa: "زنده‌تر" } })).assertStatus(
            200,
        );

        (await send(client, admin, "post", `/api/v1/admin/post-tags/${liveTag.id}/merge`, { into_id: into.id })).assertStatus(
            200,
        );
        (await del(client, admin, `/api/v1/admin/post-tags/${soonTag.id}`)).assertStatus(204);
        (await del(client, admin, `/api/v1/admin/post-categories/${liveCategory.id}`)).assertStatus(204);
    });

    test("another shop's taxonomy stays invisible", async ({ client, assert }) => {
        const owner = await createMember({ role: "owner" });
        await insertPostCategory("foreign-category", OTHER_TENANT_ID);
        const foreignTag = await insertPostTag("foreign-tag", OTHER_TENANT_ID);
        await linkTag(
            (await createPostApi(client, owner, { title: { fa: "ما" } })).id,
            (await createTag(client, owner, { name: { fa: "ما" } })).id,
        );
        const categories = tree((await get(client, owner, "/api/v1/admin/post-categories")).body());
        assert.lengthOf(categories, 0);
        const tags = (await get(client, owner, "/api/v1/admin/post-tags")).body() as { data: TagBody[] };
        assert.deepEqual(
            tags.data.map((tag) => tag.name.fa),
            ["ما"],
        );
        (await del(client, owner, `/api/v1/admin/post-tags/${foreignTag}`)).assertStatus(404);
    });
});
