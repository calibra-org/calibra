import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import type User from "#models/user";
import {
    createCustomer,
    createForeignImage,
    createImage,
    createOwner,
    dropOtherTenant,
    ensureOtherTenant,
    OTHER_TENANT_ID,
    useTemplate,
} from "#tests/helpers/composer";
import { createMember } from "#tests/helpers/members";
import { createPageApi, errorCode } from "#tests/helpers/pages";
import {
    type AdminPostBody,
    createPostApi,
    insertBarePosts,
    insertForeignPost,
    insertPostCategory,
    insertPostTag,
    markPostPublished,
    markPostScheduled,
    postAuditCount,
    setPostDraft,
    setPostEnTitle,
} from "#tests/helpers/posts";

/**
 * Admin Posts (blog spec §3.2, §3.2.1, §3.16): auth, create, the list with its tabs, filters and
 * folded search, counts, slug rules and history, meta PATCH with tenant checks and no-op detection,
 * the live-affecting gate for staff (each field × state), pins and their cap, trash / restore /
 * duplicate / delete permanently with references, the post limit and tenant isolation.
 */

const data = (body: unknown) => (body as { data: AdminPostBody }).data;
const ids = (body: unknown) => (body as { data: AdminPostBody[] }).data.map((post) => post.id);

const get = (client: Parameters<typeof createPostApi>[0], user: User, url: string) => client.get(url).loginAs(user);
const post = (client: Parameters<typeof createPostApi>[0], user: User, url: string, body: object = {}) =>
    client
        .post(url)
        .loginAs(user)
        .json(body as never);
const patch = (client: Parameters<typeof createPostApi>[0], user: User, url: string, body: object) =>
    client
        .patch(url)
        .loginAs(user)
        .json(body as never);
const del = (client: Parameters<typeof createPostApi>[0], user: User, url: string) => client.delete(url).loginAs(user);

const staffMember = () => createMember({ role: "staff", displayName: "نویسنده" });
const adminMember = () => createMember({ role: "admin", displayName: "مدیر" });

test.group("Admin posts", (group) => {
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
        (await client.get("/api/v1/admin/posts")).assertStatus(401);
        const shopper = await createCustomer();
        (await get(client, shopper, "/api/v1/admin/posts")).assertStatus(401);
        const foreign = await createMember({ role: "owner", tenantId: OTHER_TENANT_ID });
        (await get(client, foreign, "/api/v1/admin/posts")).assertStatus(404);
    });

    test("staff create a hidden draft: slug from the title, the creator as author, the first category primary", async ({
        client,
        assert,
    }) => {
        const staff = await staffMember();
        const news = await insertPostCategory("news");
        const guides = await insertPostCategory("guides");
        const tag = await insertPostTag("phones");
        const res = await post(client, staff, "/api/v1/admin/posts", {
            title: { fa: "راهنمای خرید گوشی" },
            category_ids: [guides, news],
            tag_ids: [tag],
        });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const created = data(res.body());
        assert.equal(created.slug, "راهنمای-خرید-گوشی");
        assert.equal(created.url_path, `/blog/${encodeURIComponent("راهنمای-خرید-گوشی")}`);
        assert.equal(created.display_status, "draft");
        assert.isFalse(created.visible);
        assert.isTrue(created.has_unpublished_changes);
        assert.deepEqual(created.title, { fa: "راهنمای خرید گوشی" });
        assert.equal(created.author_user_id, Number(staff.id));
        assert.deepEqual(created.author, { id: Number(staff.id), name: "نویسنده" });
        assert.equal(created.primary_category_id, guides);
        assert.sameMembers(created.category_ids, [guides, news]);
        assert.deepEqual(created.tag_ids, [tag]);
        assert.deepEqual(created.limits, { max_posts: 2000, used: 1 });
        assert.equal(await postAuditCount("posts.create"), 1);

        const again = await createPostApi(client, staff, { title: { fa: "راهنمای خرید گوشی" } });
        assert.equal(again.slug, "راهنمای-خرید-گوشی-2");
        const digits = await createPostApi(client, staff, { title: { fa: "۱۴۰۵" } });
        assert.equal(digits.slug, "post-1405");
        const reserved = await createPostApi(client, staff, { title: { fa: "Feed" } });
        assert.equal(reserved.slug, "feed-2");
    });

    test("create refuses another shop's categories and tags, markup in the title, and too many categories", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const foreignCategory = await insertPostCategory("foreign-cat", OTHER_TENANT_ID);
        const foreignTag = await insertPostTag("foreign-tag", OTHER_TENANT_ID);
        const cat = await post(client, owner, "/api/v1/admin/posts", { title: { fa: "x" }, category_ids: [foreignCategory] });
        cat.assertStatus(422);
        assert.equal(errorCode(cat.body()), "E_POST_CATEGORY_NOT_FOUND");
        const tag = await post(client, owner, "/api/v1/admin/posts", { title: { fa: "x" }, tag_ids: [foreignTag] });
        assert.equal(errorCode(tag.body()), "E_POST_TAG_NOT_FOUND");
        const html = await post(client, owner, "/api/v1/admin/posts", { title: { fa: "<script>x</script>" } });
        html.assertStatus(422);
        assert.equal(errorCode(html.body()), "text_html");
        const many = await post(client, owner, "/api/v1/admin/posts", { title: { fa: "x" }, category_ids: [1, 2, 3, 4, 5, 6] });
        many.assertStatus(422);
        assert.equal(await postAuditCount("posts.create"), 0);
    });

    test("list tabs, counts, filters, folded search and the pinned order", async ({ client, assert }) => {
        const owner = await createOwner();
        const other = await adminMember();
        const cat = await insertPostCategory("news");
        const tag = await insertPostTag("tips");
        const published = await createPostApi(client, owner, { title: { fa: "کتاب‌های تازه" }, category_ids: [cat] });
        const hidden = await createPostApi(client, owner, { title: { fa: "نوشتهٔ پنهان" }, tag_ids: [tag] });
        const draft = await createPostApi(client, other, { title: { fa: "پیش‌نویس" } });
        const scheduled = await createPostApi(client, owner, { title: { fa: "زمان‌دار" } });
        const trashed = await createPostApi(client, owner, { title: { fa: "دورریختنی" } });
        await markPostPublished(published.id);
        await markPostPublished(hidden.id, false);
        await markPostScheduled(scheduled.id);
        (await del(client, owner, `/api/v1/admin/posts/${trashed.id}`)).assertStatus(204);
        (await patch(client, owner, `/api/v1/admin/posts/${draft.id}`, { pinned: true })).assertStatus(200);
        (await patch(client, owner, `/api/v1/admin/posts/${published.id}`, { pinned: true })).assertStatus(200);

        const list = await get(client, owner, "/api/v1/admin/posts");
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.sameMembers(ids(list.body()), [published.id, hidden.id, draft.id, scheduled.id]);

        const tab = async (status: string) => ids((await get(client, owner, `/api/v1/admin/posts?status=${status}`)).body());
        assert.deepEqual(await tab("published"), [published.id]);
        assert.deepEqual(await tab("hidden"), [hidden.id]);
        assert.deepEqual(await tab("draft"), [draft.id]);
        assert.deepEqual(await tab("scheduled"), [scheduled.id]);
        assert.deepEqual(await tab("trash"), [trashed.id]);
        assert.deepEqual(await tab("pinned"), [draft.id, published.id], "pin order, oldest pin first");

        const counts = await get(client, owner, "/api/v1/admin/posts/counts");
        counts.assertStatus(200);
        counts.assertAgainstApiSpec();
        assert.deepEqual(counts.body().data, { all: 4, published: 1, scheduled: 1, draft: 1, hidden: 1, pinned: 2, trash: 1 });

        assert.deepEqual(ids((await get(client, owner, `/api/v1/admin/posts?category_id=${cat}`)).body()), [published.id]);
        assert.deepEqual(ids((await get(client, owner, `/api/v1/admin/posts?tag_id=${tag}`)).body()), [hidden.id]);
        assert.deepEqual(ids((await get(client, owner, `/api/v1/admin/posts?author_id=${other.id}`)).body()), [draft.id]);

        const arabic = await get(client, owner, `/api/v1/admin/posts?q=${encodeURIComponent("كتاب تازه")}`);
        assert.deepEqual(ids(arabic.body()), [published.id], "Arabic kaf folds to Persian keheh; every word matches");
        const yeh = await get(client, owner, `/api/v1/admin/posts?q=${encodeURIComponent("پيش")}`);
        assert.deepEqual(ids(yeh.body()), [draft.id], "Arabic yeh folds to Persian yeh");
        const bySlug = await get(client, owner, `/api/v1/admin/posts?q=${encodeURIComponent(hidden.slug)}`);
        assert.deepEqual(ids(bySlug.body()), [hidden.id]);

        const byTitle = await get(client, owner, "/api/v1/admin/posts?sort[]=title:asc");
        byTitle.assertStatus(200);
        assert.lengthOf(ids(byTitle.body()), 4);
        const row = (byTitle.body() as { data: AdminPostBody[] }).data.find((entry) => entry.id === published.id)!;
        assert.equal(row.display_status, "published");
        assert.isFalse(row.has_unpublished_changes);

        const staff = await staffMember();
        const asStaff = (await get(client, staff, "/api/v1/admin/posts")).body() as { data: AdminPostBody[] };
        assert.equal(asStaff.data.find((entry) => entry.id === draft.id)!.author_name, "مدیر", "staff see who wrote each post");
    });

    test("slug check: invalid, reserved, taken, history; rename keeps 3 old slugs", async ({ client, assert }) => {
        const owner = await createOwner();
        for (const [raw, reason] of [
            ["123", "invalid"],
            ["!!!", "invalid"],
            ["page", "reserved"],
            ["category", "reserved"],
            ["feed", "reserved"],
        ]) {
            const check = await get(client, owner, `/api/v1/admin/posts/slug-check?slug=${encodeURIComponent(raw)}`);
            check.assertStatus(200);
            check.assertAgainstApiSpec();
            assert.equal(check.body().data.reason, reason, raw);
        }
        const reserved = await post(client, owner, "/api/v1/admin/posts", { title: { fa: "x" }, slug: "tag" });
        assert.equal(errorCode(reserved.body()), "E_POST_SLUG_RESERVED");
        const invalid = await post(client, owner, "/api/v1/admin/posts", { title: { fa: "x" }, slug: "123" });
        assert.equal(errorCode(invalid.body()), "E_POST_SLUG_INVALID");

        const first = await createPostApi(client, owner, { title: { fa: "اول" }, slug: "first" });
        const second = await createPostApi(client, owner, { title: { fa: "دوم" }, slug: "second" });
        const taken = await post(client, owner, "/api/v1/admin/posts", { title: { fa: "x" }, slug: "first" });
        assert.equal(errorCode(taken.body()), "E_POST_SLUG_TAKEN");

        const renamed = await patch(client, owner, `/api/v1/admin/posts/${first.id}`, { slug: "first-renamed" });
        renamed.assertStatus(200);
        renamed.assertAgainstApiSpec();
        assert.deepEqual(data(renamed.body()).old_slugs, ["first"]);
        assert.equal(await postAuditCount("posts.rename"), 1);
        const history = await get(client, owner, `/api/v1/admin/posts/slug-check?slug=first&post_id=${second.id}`);
        assert.deepEqual(history.body().data, { slug: "first", available: false, reason: "history" });
        const own = await get(client, owner, `/api/v1/admin/posts/slug-check?slug=first&post_id=${first.id}`);
        assert.isTrue(own.body().data.available);

        for (const slug of ["step-1", "step-2", "step-3"]) {
            (await patch(client, owner, `/api/v1/admin/posts/${first.id}`, { slug })).assertStatus(200);
        }
        const final = data((await get(client, owner, `/api/v1/admin/posts/${first.id}`)).body());
        assert.deepEqual(final.old_slugs, ["step-2", "step-1", "first-renamed"]);
        const freed = await get(client, owner, `/api/v1/admin/posts/slug-check?slug=first&post_id=${second.id}`);
        assert.isTrue(freed.body().data.available);
    });

    test("PATCH meta: excerpt, SEO, keyword, cover, author, taxonomy; a repeat writes no audit row", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const author = await staffMember();
        const cover = await createImage("cover");
        const og = await createImage("og");
        const a = await insertPostCategory("a");
        const b = await insertPostCategory("b");
        const tag = await insertPostTag("t");
        const created = await createPostApi(client, owner, { title: { fa: "نوشته" } });
        const body = {
            excerpt: { fa: "خلاصهٔ کوتاه", en: "ignored without an English title" },
            seo: { fa: { title: "عنوان سئو", description: "توضیح سئو" } },
            focus_keyword: { fa: "گوشی" },
            cover_media_id: Number(cover.id),
            cover_alt: { fa: "تصویر جلد" },
            og_image_id: Number(og.id),
            author_user_id: Number(author.id),
            category_ids: [a],
            primary_category_id: b,
            tag_ids: [tag],
            noindex: true,
        };
        const res = await patch(client, owner, `/api/v1/admin/posts/${created.id}`, body);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const updated = data(res.body());
        assert.deepEqual(updated.excerpt, { fa: "خلاصهٔ کوتاه", en: null });
        assert.deepEqual(updated.seo.fa, { title: "عنوان سئو", description: "توضیح سئو" });
        assert.deepEqual(updated.focus_keyword, { fa: "گوشی", en: null });
        assert.deepEqual(updated.cover_alt, { fa: "تصویر جلد", en: null });
        assert.equal(updated.cover_media_id, Number(cover.id));
        assert.equal(updated.cover_url, cover.url);
        assert.equal(updated.og_image_id, Number(og.id));
        assert.deepEqual(updated.author, { id: Number(author.id), name: "نویسنده" });
        assert.equal(updated.primary_category_id, b, "a primary outside the categories joins them");
        assert.sameMembers(updated.category_ids, [a, b]);
        assert.deepEqual(updated.tag_ids, [tag]);
        assert.isTrue(updated.noindex);
        assert.equal(await postAuditCount("posts.update"), 1);

        (await patch(client, owner, `/api/v1/admin/posts/${created.id}`, body)).assertStatus(200);
        assert.equal(await postAuditCount("posts.update"), 1, "same values: no audit row");

        const dropPrimary = data((await patch(client, owner, `/api/v1/admin/posts/${created.id}`, { category_ids: [a] })).body());
        assert.isNull(dropPrimary.primary_category_id, "categories without the primary clear it");

        await setPostEnTitle(created.id, "A post");
        const en = data((await patch(client, owner, `/api/v1/admin/posts/${created.id}`, { excerpt: { en: "Short" } })).body());
        assert.deepEqual(en.excerpt, { fa: "خلاصهٔ کوتاه", en: "Short" });
        const audit = await db
            .from("admin_audit_log")
            .where("action", "posts.update")
            .where("entity_kind", "shop_post")
            .orderBy("id", "desc")
            .first();
        assert.deepEqual(audit.payload.changes, ["excerpt"]);
    });

    test("PATCH refuses another shop's media, categories and tags, non-members as author, trashed posts", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const created = await createPostApi(client, owner, { title: { fa: "نوشته" } });
        const url = `/api/v1/admin/posts/${created.id}`;
        const foreignImage = await createForeignImage();
        const cover = await patch(client, owner, url, { cover_media_id: foreignImage });
        cover.assertStatus(422);
        assert.equal(errorCode(cover.body()), "E_POST_MEDIA_NOT_FOUND");
        assert.equal(
            errorCode((await patch(client, owner, url, { og_image_id: foreignImage })).body()),
            "E_POST_MEDIA_NOT_FOUND",
        );
        const foreignMember = await createMember({ role: "owner", tenantId: OTHER_TENANT_ID });
        assert.equal(
            errorCode((await patch(client, owner, url, { author_user_id: Number(foreignMember.id) })).body()),
            "E_POST_AUTHOR_NOT_MEMBER",
        );
        const shopper = await createCustomer();
        assert.equal(
            errorCode((await patch(client, owner, url, { author_user_id: Number(shopper.id) })).body()),
            "E_POST_AUTHOR_NOT_MEMBER",
        );
        const foreignCategory = await insertPostCategory("fc", OTHER_TENANT_ID);
        assert.equal(
            errorCode((await patch(client, owner, url, { category_ids: [foreignCategory] })).body()),
            "E_POST_CATEGORY_NOT_FOUND",
        );
        assert.equal(
            errorCode((await patch(client, owner, url, { primary_category_id: foreignCategory })).body()),
            "E_POST_CATEGORY_NOT_FOUND",
        );
        const foreignTag = await insertPostTag("ft", OTHER_TENANT_ID);
        assert.equal(errorCode((await patch(client, owner, url, { tag_ids: [foreignTag] })).body()), "E_POST_TAG_NOT_FOUND");
        assert.equal(await postAuditCount("posts.update"), 0);

        (await del(client, owner, url)).assertStatus(204);
        const trashed = await patch(client, owner, url, { noindex: true });
        trashed.assertStatus(409);
        assert.equal(errorCode(trashed.body()), "E_POST_TRASHED");
    });

    test("§3.2.1: staff change every field of a draft, but no live-affecting field of a live or scheduled post", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const staff = await staffMember();
        const admin = await adminMember();
        const cover = await createImage("cover");
        const cat = await insertPostCategory("c");
        const tag = await insertPostTag("t");
        const fields: Record<string, object> = {
            slug: { slug: "new-address" },
            excerpt: { excerpt: { fa: "خلاصه" } },
            seo: { seo: { fa: { title: "سئو" } } },
            noindex: { noindex: true },
            cover_media_id: { cover_media_id: Number(cover.id) },
            cover_alt: { cover_alt: { fa: "جلد" } },
            og_image_id: { og_image_id: Number(cover.id) },
            author_user_id: { author_user_id: Number(admin.id) },
            primary_category_id: { primary_category_id: cat },
            category_ids: { category_ids: [cat] },
            tag_ids: { tag_ids: [tag] },
        };

        const live = await createPostApi(client, owner, { title: { fa: "منتشرشده" } });
        await markPostPublished(live.id);
        const scheduled = await createPostApi(client, owner, { title: { fa: "زمان‌دار" } });
        await markPostScheduled(scheduled.id);
        for (const target of [live, scheduled]) {
            for (const [field, body] of Object.entries(fields)) {
                const res = await patch(client, staff, `/api/v1/admin/posts/${target.id}`, body);
                res.assertStatus(403);
                assert.equal(errorCode(res.body()), "E_FORBIDDEN_CAPABILITY", `${field} on ${target.title.fa}`);
                assert.include(res.body().errors[0].fields, field);
            }
            const keyword = await patch(client, staff, `/api/v1/admin/posts/${target.id}`, { focus_keyword: { fa: "کلید" } });
            keyword.assertStatus(200);
        }
        const untouched = data((await get(client, owner, `/api/v1/admin/posts/${live.id}`)).body());
        assert.equal(untouched.slug, live.slug);
        assert.isFalse(untouched.noindex);
        assert.equal(await postAuditCount("posts.update"), 2, "only the two focus keyword changes");

        const draft = await createPostApi(client, owner, { title: { fa: "پیش‌نویس" } });
        for (const [field, body] of Object.entries(fields)) {
            const res = await patch(client, staff, `/api/v1/admin/posts/${draft.id}`, body);
            res.assertStatus(200);
            assert.notEqual(errorCode(res.body()), "E_FORBIDDEN_CAPABILITY", field);
        }

        for (const [field, body] of Object.entries(fields)) {
            if (field === "slug") continue;
            const res = await patch(client, admin, `/api/v1/admin/posts/${live.id}`, body);
            res.assertStatus(200);
        }
        (await patch(client, admin, `/api/v1/admin/posts/${live.id}`, { slug: "admin-moved-it" })).assertStatus(200);
    });

    test("pins: staff may not pin any post, admins may, at most 50", async ({ client, assert }) => {
        const staff = await staffMember();
        const admin = await adminMember();
        const draft = await createPostApi(client, staff, { title: { fa: "پیش‌نویس" } });
        const refused = await patch(client, staff, `/api/v1/admin/posts/${draft.id}`, { pinned: true });
        refused.assertStatus(403);
        assert.equal(errorCode(refused.body()), "E_FORBIDDEN_CAPABILITY");

        const pinned = data((await patch(client, admin, `/api/v1/admin/posts/${draft.id}`, { pinned: true })).body());
        assert.isTrue(pinned.pinned);
        assert.equal(pinned.pin_position, 0);
        const unpinned = data((await patch(client, admin, `/api/v1/admin/posts/${draft.id}`, { pinned: false })).body());
        assert.isFalse(unpinned.pinned);
        assert.isNull(unpinned.pin_position);

        await insertBarePosts(50, { pinned: true });
        const cap = await patch(client, admin, `/api/v1/admin/posts/${draft.id}`, { pinned: true });
        cap.assertStatus(422);
        assert.equal(errorCode(cap.body()), "E_POSTS_PIN_LIMIT");
    });

    test("published_at: an admin moves a published post's first-publish date into the past; the blog reorders", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const staff = await staffMember();
        const older = await createPostApi(client, owner, { title: { fa: "اول" } });
        const newer = await createPostApi(client, owner, { title: { fa: "دوم" } });
        await markPostPublished(older.id);
        await markPostPublished(newer.id);
        const blog = async () =>
            (
                (await client.get("/api/v1/storefront/posts").header("Accept-Language", "fa")).body() as {
                    data: Array<{ id: number }>;
                }
            ).data.map((card) => card.id);
        assert.deepEqual(await blog(), [newer.id, older.id]);

        const past = new Date(Date.now() - 10 * 86_400_000);
        past.setUTCMilliseconds(0);
        const moved = await patch(client, owner, `/api/v1/admin/posts/${newer.id}`, { published_at: past.toISOString() });
        moved.assertStatus(200);
        moved.assertAgainstApiSpec();
        assert.equal(Date.parse(data(moved.body()).published_at!), past.getTime());
        assert.deepEqual(await blog(), [older.id, newer.id], "the blog lists by the new date");
        assert.equal(await postAuditCount("posts.update"), 1);

        (await patch(client, owner, `/api/v1/admin/posts/${newer.id}`, { published_at: past.toISOString() })).assertStatus(200);
        assert.equal(await postAuditCount("posts.update"), 1, "the same date: no audit row");

        const future = await patch(client, owner, `/api/v1/admin/posts/${newer.id}`, {
            published_at: new Date(Date.now() + 86_400_000).toISOString(),
        });
        future.assertStatus(422);
        assert.equal(errorCode(future.body()), "E_POST_PUBLISHED_AT_INVALID");

        const refused = await patch(client, staff, `/api/v1/admin/posts/${newer.id}`, {
            published_at: new Date(past.getTime() - 86_400_000).toISOString(),
        });
        refused.assertStatus(403);
        assert.equal(errorCode(refused.body()), "E_FORBIDDEN_CAPABILITY");

        const draft = await createPostApi(client, owner, { title: { fa: "پیش‌نویس" } });
        const never = await patch(client, owner, `/api/v1/admin/posts/${draft.id}`, { published_at: past.toISOString() });
        never.assertStatus(409);
        assert.equal(errorCode(never.body()), "E_POST_NEVER_PUBLISHED");
    });

    test("list rows carry the draft's publish readiness: six checks, the failing ones in the meter's order", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const category = await insertPostCategory("guides");
        const cover = await createImage();
        const bare = await createPostApi(client, owner, { title: { fa: "بی‌جلد" } });
        const ready = await createPostApi(client, owner, { title: { fa: "آماده" }, category_ids: [category] });
        await setPostDraft(ready.id, {
            type: "doc",
            content: [
                { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "بخش" }] },
                {
                    type: "paragraph",
                    content: [
                        {
                            type: "text",
                            text: "این یک متن بلند برای خلاصهٔ خودکار است که از هشتاد نویسه بیشتر می‌شود تا هشدار نیاید.",
                        },
                    ],
                },
            ],
        });
        (
            await patch(client, owner, `/api/v1/admin/posts/${ready.id}`, {
                cover_media_id: Number(cover.id),
                seo: { fa: { description: "توضیح جست‌وجو" } },
            })
        ).assertStatus(200);

        const list = await get(client, owner, "/api/v1/admin/posts");
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        const rows = (
            list.body() as { data: Array<{ id: number; readiness: { passed: number; total: number; missing: string[] } }> }
        ).data;
        const of = (id: number) => rows.find((row) => row.id === id)!.readiness;
        assert.deepEqual(of(bare.id), {
            passed: 2,
            total: 6,
            missing: ["noCover", "shortExcerpt", "noCategory", "noSeoDescription"],
        });
        assert.deepEqual(of(ready.id), { passed: 6, total: 6, missing: [] });
    });

    test("related posts: set, reorder and clear; at most 3, never itself or another shop's; staff locked on live posts; duplicate copies them", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const staff = await staffMember();
        const main = await createPostApi(client, owner, { title: { fa: "اصلی" } });
        const a = await createPostApi(client, owner, { title: { fa: "الف" } });
        const b = await createPostApi(client, owner, { title: { fa: "ب" } });
        const c = await createPostApi(client, owner, { title: { fa: "ج" } });
        const d = await createPostApi(client, owner, { title: { fa: "د" } });
        const url = `/api/v1/admin/posts/${main.id}`;

        const set = await patch(client, owner, url, { related_post_ids: [b.id, a.id] });
        set.assertStatus(200);
        set.assertAgainstApiSpec();
        const picked = (body: unknown) =>
            (body as { data: { related_posts: Array<{ id: number; title: { fa: string } }> } }).data.related_posts;
        assert.deepEqual(
            picked(set.body()).map((row) => row.id),
            [b.id, a.id],
        );
        assert.equal(picked(set.body())[0]!.title.fa, "ب");
        assert.equal(await postAuditCount("posts.update"), 1);

        (await patch(client, owner, url, { related_post_ids: [b.id, a.id] })).assertStatus(200);
        assert.equal(await postAuditCount("posts.update"), 1, "the same order: no audit row");

        const reordered = await patch(client, owner, url, { related_post_ids: [a.id, b.id, c.id] });
        assert.deepEqual(
            picked(reordered.body()).map((row) => row.id),
            [a.id, b.id, c.id],
        );
        assert.deepEqual(
            picked((await get(client, owner, url)).body()).map((row) => row.id),
            [a.id, b.id, c.id],
            "the order is stored",
        );

        (await patch(client, owner, url, { related_post_ids: [a.id, b.id, c.id, d.id] })).assertStatus(422);
        const self = await patch(client, owner, url, { related_post_ids: [main.id] });
        self.assertStatus(422);
        assert.equal(errorCode(self.body()), "E_POST_RELATED_INVALID");
        const foreign = await patch(client, owner, url, { related_post_ids: [await insertForeignPost()] });
        foreign.assertStatus(422);
        assert.equal(errorCode(foreign.body()), "E_POST_RELATED_INVALID");

        const copy = await post(client, owner, `${url}/duplicate`);
        copy.assertStatus(201);
        assert.deepEqual(
            picked(copy.body()).map((row) => row.id),
            [a.id, b.id, c.id],
        );

        (await patch(client, staff, url, { related_post_ids: [c.id] })).assertStatus(200);
        await markPostPublished(main.id);
        const locked = await patch(client, staff, url, { related_post_ids: [] });
        locked.assertStatus(403);
        assert.equal(errorCode(locked.body()), "E_FORBIDDEN_CAPABILITY");

        const cleared = await patch(client, owner, url, { related_post_ids: [] });
        assert.deepEqual(picked(cleared.body()), []);

        await patch(client, owner, url, { related_post_ids: [d.id] });
        await del(client, owner, `/api/v1/admin/posts/${d.id}`).then((res) => res.assertStatus(204));
        (await del(client, owner, `/api/v1/admin/posts/${d.id}/permanent`)).assertStatus(204);
        assert.deepEqual(picked((await get(client, owner, url)).body()), [], "a permanent delete drops the pick");
    });

    test("pins: two concurrent pins at 49 pinned posts never pass the cap of 50", async ({ client, assert }) => {
        const admin = await adminMember();
        const first = await createPostApi(client, admin, { title: { fa: "یکم" } });
        const second = await createPostApi(client, admin, { title: { fa: "دوم" } });
        await insertBarePosts(49, { pinned: true });
        const results = await Promise.all(
            [first, second].map((target) => patch(client, admin, `/api/v1/admin/posts/${target.id}`, { pinned: true })),
        );
        assert.sameMembers(
            results.map((res) => res.status()),
            [200, 422],
        );
        const pinned = await db.from("shop_posts").where("pinned", true).whereNull("deleted_at").count("* as total");
        assert.equal(Number(pinned[0]!.total), 50);
    });

    test("trash: staff only before the post is live; trash drops the pin; restore of a live post needs an admin", async ({
        client,
        assert,
    }) => {
        const staff = await staffMember();
        const admin = await adminMember();
        const draft = await createPostApi(client, staff, { title: { fa: "پیش‌نویس" } });
        (await del(client, staff, `/api/v1/admin/posts/${draft.id}`)).assertStatus(204);
        const restored = await post(client, staff, `/api/v1/admin/posts/${draft.id}/restore`);
        restored.assertStatus(200);
        restored.assertAgainstApiSpec();
        assert.isNull(data(restored.body()).deleted_at);

        const live = await createPostApi(client, admin, { title: { fa: "منتشرشده" } });
        await markPostPublished(live.id);
        (await patch(client, admin, `/api/v1/admin/posts/${live.id}`, { pinned: true })).assertStatus(200);
        const refused = await del(client, staff, `/api/v1/admin/posts/${live.id}`);
        refused.assertStatus(403);
        assert.equal(errorCode(refused.body()), "E_FORBIDDEN_CAPABILITY");
        (await del(client, admin, `/api/v1/admin/posts/${live.id}`)).assertStatus(204);
        const row = await db.from("shop_posts").where("id", live.id).first();
        assert.isFalse(row.pinned);
        assert.isNull(row.pin_position);
        assert.equal(await postAuditCount("posts.trash"), 2);

        (await post(client, staff, `/api/v1/admin/posts/${live.id}/restore`)).assertStatus(403);
        const back = data((await post(client, admin, `/api/v1/admin/posts/${live.id}/restore`)).body());
        assert.equal(back.display_status, "published");
        assert.isFalse(back.pinned);
    });

    test("duplicate copies the draft and meta, not SEO, pin or publish state", async ({ client, assert }) => {
        const owner = await createOwner();
        const cat = await insertPostCategory("c");
        const source = await createPostApi(client, owner, { title: { fa: "اصلی" }, slug: "original", category_ids: [cat] });
        await setPostDraft(source.id, {
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: "متن" }] }],
        });
        await patch(client, owner, `/api/v1/admin/posts/${source.id}`, {
            excerpt: { fa: "خلاصه" },
            seo: { fa: { title: "سئو" } },
        });
        await markPostPublished(source.id);
        const res = await post(client, owner, `/api/v1/admin/posts/${source.id}/duplicate`);
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const copy = data(res.body());
        assert.equal(copy.slug, "original-2");
        assert.deepEqual(copy.title, { fa: "اصلی (کپی)" });
        assert.equal(copy.display_status, "draft");
        assert.deepEqual(copy.excerpt, { fa: "خلاصه", en: null });
        assert.deepEqual(copy.seo.fa, { title: null, description: null });
        assert.deepEqual(copy.category_ids, [cat]);
        assert.equal(copy.primary_category_id, cat);
        const row = await db.from("shop_posts").where("id", copy.id).first();
        assert.equal(row.draft.content[0].content[0].text, "متن");
        assert.equal(await postAuditCount("posts.duplicate"), 1);
    });

    test("delete permanently: only from the trash and only while nothing links to it", async ({ client, assert }) => {
        const owner = await createOwner();
        const target = await createPostApi(client, owner, { title: { fa: "هدف" } });
        const linker = await createPostApi(client, owner, { title: { fa: "پیوند دهنده" } });
        const notTrashed = await del(client, owner, `/api/v1/admin/posts/${target.id}/permanent`);
        notTrashed.assertStatus(409);
        assert.equal(errorCode(notTrashed.body()), "E_POST_NOT_TRASHED");

        await setPostDraft(linker.id, {
            type: "doc",
            content: [
                {
                    type: "paragraph",
                    content: [
                        {
                            type: "text",
                            text: "ببینید",
                            marks: [{ type: "link", attrs: { link: { v: 1, kind: "post", id: target.id } } }],
                        },
                    ],
                },
            ],
        });
        const refs = await get(client, owner, `/api/v1/admin/posts/${target.id}/references`);
        refs.assertStatus(200);
        refs.assertAgainstApiSpec();
        assert.deepEqual(refs.body().data, [
            {
                surface: "post_draft",
                page_id: null,
                post_id: linker.id,
                page_key: null,
                section_id: null,
                label: { fa: "پیوند دهنده" },
            },
        ]);

        (await del(client, owner, `/api/v1/admin/posts/${target.id}`)).assertStatus(204);
        const referenced = await del(client, owner, `/api/v1/admin/posts/${target.id}/permanent`);
        referenced.assertStatus(409);
        assert.equal(errorCode(referenced.body()), "E_POST_REFERENCED");

        await setPostDraft(linker.id, { type: "doc", content: [{ type: "paragraph" }] });
        (await del(client, owner, `/api/v1/admin/posts/${target.id}/permanent`)).assertStatus(204);
        assert.isNull(await db.from("shop_posts").where("id", target.id).first());
        assert.isNull(await db.from("shop_post_slugs").where("slug", target.slug).first());
        assert.equal(await postAuditCount("posts.delete"), 1);
    });

    test("a post body linking to a content page blocks the page's permanent delete and lists the post", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const page = await createPageApi(client, owner, { preset: "terms", title: { fa: "قوانین" } });
        const linker = await createPostApi(client, owner, { title: { fa: "راهنمای خرید" } });
        const linking = {
            type: "doc",
            content: [
                {
                    type: "paragraph",
                    content: [
                        {
                            type: "text",
                            text: "قوانین",
                            marks: [{ type: "link", attrs: { link: { v: 1, kind: "shop_page", id: page.id } } }],
                        },
                    ],
                },
            ],
        };
        await setPostDraft(linker.id, linking);
        await markPostPublished(linker.id);

        const refs = await get(client, owner, `/api/v1/admin/pages/${page.id}/references`);
        refs.assertStatus(200);
        refs.assertAgainstApiSpec();
        assert.deepEqual(
            refs.body().data.map((ref: { surface: string; post_id: number | null }) => [ref.surface, ref.post_id]),
            [
                ["post_draft", linker.id],
                ["post_published", linker.id],
            ],
        );

        (await del(client, owner, `/api/v1/admin/pages/${page.id}`)).assertStatus(204);
        const referenced = await del(client, owner, `/api/v1/admin/pages/${page.id}/permanent`);
        referenced.assertStatus(409);
        assert.equal(errorCode(referenced.body()), "E_PAGE_REFERENCED");

        (await del(client, owner, `/api/v1/admin/posts/${linker.id}`)).assertStatus(204);
        (await del(client, owner, `/api/v1/admin/pages/${page.id}/permanent`)).assertStatus(204);
    });

    test("tenant isolation and the post limit", async ({ client, assert }) => {
        const owner = await createOwner();
        const foreign = await insertForeignPost("foreign-post");
        for (const res of [
            await get(client, owner, `/api/v1/admin/posts/${foreign}`),
            await patch(client, owner, `/api/v1/admin/posts/${foreign}`, { noindex: true }),
            await del(client, owner, `/api/v1/admin/posts/${foreign}`),
            await get(client, owner, `/api/v1/admin/posts/${foreign}/references`),
        ]) {
            res.assertStatus(404);
            assert.equal(errorCode(res.body()), "E_POST_NOT_FOUND");
        }
        const sameSlug = await createPostApi(client, owner, { title: { fa: "x" }, slug: "foreign-post" });
        assert.equal(sameSlug.slug, "foreign-post", "slugs are per shop");
        assert.notInclude(ids((await get(client, owner, "/api/v1/admin/posts?status=all&limit=100")).body()), foreign);
        (await get(client, owner, "/api/v1/admin/posts/0")).assertStatus(404);

        await insertBarePosts(1999);
        const over = await post(client, owner, "/api/v1/admin/posts", { title: { fa: "یکی بیشتر" } });
        over.assertStatus(422);
        assert.equal(errorCode(over.body()), "E_POSTS_LIMIT");
    });
});
