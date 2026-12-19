import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import ShopPostComment from "#models/shop_post_comment";
import { createShopper } from "#tests/helpers/account";
import { dropOtherTenant, ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/composer";
import { createMember } from "#tests/helpers/members";
import { insertBarePosts, insertForeignPost, markPostPublished } from "#tests/helpers/posts";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Admin blog comments «دیدگاه‌ها»: the moderation queue (TableView, search, counts), one comment
 * with its thread, moderation with a same-value no-op, the shop's reply, bulk moderation, the
 * per-post switch through the post meta form, audit rows, staff access and shop isolation.
 */

interface AdminComment {
    id: number;
    post_id: number;
    post: { id: number; title: string; url_path: string; comments_enabled: boolean } | null;
    parent_id: number | null;
    parent_excerpt: string | null;
    author_name: string;
    is_shop_reply: boolean;
    body: string;
    status: string;
    reply_count: number;
    thread?: AdminComment[];
}

const dataOf = <T>(body: unknown) => (body as { data: T }).data;

async function livePost(slug = "moderated"): Promise<number> {
    const [id] = await insertBarePosts(1, { prefix: slug });
    await markPostPublished(id!);
    return id!;
}

async function comment(
    postId: number,
    opts: { status?: string; parentId?: number; body?: string; author?: string; tenantId?: number } = {},
): Promise<number> {
    const now = DateTime.utc().toSQL()!;
    const [row] = (await db
        .connection("postgres_admin")
        .table("shop_post_comments")
        .insert({
            tenant_id: opts.tenantId ?? TEST_TENANT_ID,
            post_id: postId,
            parent_id: opts.parentId ?? null,
            author_name: opts.author ?? "سارا",
            body: opts.body ?? "دیدگاهی برای بررسی",
            status: opts.status ?? "pending",
            created_at: now,
            updated_at: now,
        })
        .returning("id")) as Array<{ id: number }>;
    return Number(row!.id);
}

async function auditCount(action: string): Promise<number> {
    const rows = await db
        .from("admin_audit_log")
        .where("action", action)
        .where("entity_kind", "shop_post_comment")
        .count("* as total");
    return Number(rows[0]!.total);
}

async function publicCount(postId: number): Promise<number> {
    return Number((await db.from("shop_posts").where("id", postId).firstOrFail()).comments_count);
}

test.group("Admin blog comments", (group) => {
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

    test("401 without a session, 401 for a shopper token", async ({ client }) => {
        (await client.get("/api/v1/admin/post-comments")).assertStatus(401);
        const { user } = await createShopper();
        (await client.get("/api/v1/admin/post-comments").loginAs(user)).assertStatus(401);
    });

    test("staff list the queue with each row's post, filter by status and search the text", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        const postId = await livePost();
        const root = await comment(postId, { status: "approved", body: "باتری این گوشی چطور است؟" });
        await comment(postId, { parentId: root, body: "یک روز کامل", status: "approved" });
        await comment(postId, { body: "اسپم تبلیغاتی", status: "spam", author: "ربات" });

        const all = await client.get("/api/v1/admin/post-comments").loginAs(staff);
        all.assertStatus(200);
        all.assertAgainstApiSpec();
        const rows = dataOf<AdminComment[]>(all.body());
        assert.lengthOf(rows, 3);
        const reply = rows.find((row) => row.parent_id === root)!;
        assert.equal(reply.parent_excerpt, "باتری این گوشی چطور است؟");
        assert.equal(rows.find((row) => row.id === root)!.reply_count, 1);
        assert.equal(reply.post!.id, postId);

        const spam = await client.get("/api/v1/admin/post-comments?filter[]=status:eq:spam").loginAs(staff);
        assert.deepEqual(
            dataOf<AdminComment[]>(spam.body()).map((row) => row.author_name),
            ["ربات"],
        );
        const search = await client.get(`/api/v1/admin/post-comments?q=${encodeURIComponent("باطری")}`).loginAs(staff);
        assert.lengthOf(dataOf<AdminComment[]>(search.body()), 0, "a different spelling is not a match");
        const found = await client.get(`/api/v1/admin/post-comments?q=${encodeURIComponent("گوشی")}`).loginAs(staff);
        assert.deepEqual(
            dataOf<AdminComment[]>(found.body()).map((row) => row.id),
            [root],
        );
        (await client.get("/api/v1/admin/post-comments?bogus=1").loginAs(staff)).assertStatus(422);
    });

    test("counts per status take the list's filters and ignore a status filter", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        const a = await livePost("a");
        const b = await livePost("b");
        await comment(a, { status: "pending" });
        await comment(a, { status: "approved" });
        await comment(b, { status: "rejected" });
        const res = await client.get("/api/v1/admin/post-comments/counts").loginAs(staff);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(dataOf(res.body()), { any: 3, pending: 1, approved: 1, rejected: 1, spam: 0 });
        const scoped = await client
            .get(`/api/v1/admin/post-comments/counts?filter[]=post_id:in:${a}&filter[]=status:eq:spam`)
            .loginAs(staff);
        assert.deepEqual(dataOf(scoped.body()), { any: 2, pending: 1, approved: 1, rejected: 0, spam: 0 });
    });

    test("show answers the comment with its whole thread", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        const postId = await livePost();
        const root = await comment(postId, { status: "approved" });
        const reply = await comment(postId, { parentId: root, status: "pending" });
        const res = await client.get(`/api/v1/admin/post-comments/${reply}`).loginAs(staff);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(
            dataOf<AdminComment>(res.body()).thread!.map((row) => row.id),
            [root, reply],
        );
        (await client.get("/api/v1/admin/post-comments/999999").loginAs(staff)).assertStatus(404);
    });

    test("moderation moves the public count, audits once and a same-value PATCH is a no-op", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        const postId = await livePost();
        const id = await comment(postId);
        const approve = await client.patch(`/api/v1/admin/post-comments/${id}`).loginAs(staff).json({ status: "approved" });
        approve.assertStatus(200);
        approve.assertAgainstApiSpec();
        assert.equal(await publicCount(postId), 1);
        assert.equal(await auditCount("post_comments.status.update"), 1);

        (await client.patch(`/api/v1/admin/post-comments/${id}`).loginAs(staff).json({ status: "approved" })).assertStatus(200);
        assert.equal(await auditCount("post_comments.status.update"), 1, "no audit row for the same status");

        await client.patch(`/api/v1/admin/post-comments/${id}`).loginAs(staff).json({ status: "spam" });
        assert.equal(await publicCount(postId), 0);
    });

    test("hiding a thread root hides its approved replies from the count", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        const postId = await livePost();
        const root = await comment(postId, { status: "pending" });
        await comment(postId, { parentId: root, status: "approved" });
        await client.patch(`/api/v1/admin/post-comments/${root}`).loginAs(staff).json({ status: "approved" });
        assert.equal(await publicCount(postId), 2);
        await client.patch(`/api/v1/admin/post-comments/${root}`).loginAs(staff).json({ status: "rejected" });
        assert.equal(await publicCount(postId), 0);
    });

    test("the shop's reply lands under the thread root, approves a waiting root, and shows on the storefront", async ({
        client,
        assert,
    }) => {
        const staff = await createMember({ role: "staff", displayName: "پشتیبانی ولتا" });
        const postId = await livePost();
        const root = await comment(postId, { status: "pending" });
        const res = await client.post(`/api/v1/admin/post-comments/${root}/reply`).loginAs(staff).json({ body: "سلام، بله." });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const reply = dataOf<AdminComment>(res.body());
        assert.include(reply, { parent_id: root, is_shop_reply: true, status: "approved", author_name: "پشتیبانی ولتا" });
        assert.equal((await ShopPostComment.findOrFail(root)).status, "approved");
        assert.equal(await publicCount(postId), 2);
        assert.equal(await auditCount("post_comments.reply"), 1);

        const list = await client.get(`/api/v1/storefront/posts/${postId}/comments`);
        const shopReply = (
            list.body() as { data: Array<{ replies: Array<{ is_shop_reply: boolean; author_name: string | null }> }> }
        ).data[0]!.replies[0]!;
        assert.deepEqual(shopReply, { ...shopReply, is_shop_reply: true, author_name: null });

        const edit = await client
            .patch(`/api/v1/admin/post-comments/${reply.id}`)
            .loginAs(staff)
            .json({ body: "سلام، بله حتماً." });
        edit.assertStatus(200);
        assert.equal(dataOf<AdminComment>(edit.body()).body, "سلام، بله حتماً.");
        const rewrite = await client.patch(`/api/v1/admin/post-comments/${root}`).loginAs(staff).json({ body: "دست‌کاری" });
        rewrite.assertStatus(422);
        assert.equal(rewrite.body().errors[0].code, "E_COMMENT_NOT_SHOP_REPLY");
    });

    test("bulk moderation reports per item; a foreign id is not found and stays untouched", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        const postId = await livePost();
        const a = await comment(postId);
        const b = await comment(postId, { status: "approved" });
        const foreignPost = await insertForeignPost();
        const foreign = await comment(foreignPost, { tenantId: OTHER_TENANT_ID });
        const res = await client
            .post("/api/v1/admin/post-comments/bulk")
            .loginAs(staff)
            .json({ action: "approve", ids: [a, b, foreign] });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(dataOf<{ results: unknown[] }>(res.body()).results, [
            { id: a, ok: true, changed: true },
            { id: b, ok: true, changed: false },
            { id: foreign, ok: false, changed: false, code: "E_COMMENT_NOT_FOUND" },
        ]);
        assert.equal(await publicCount(postId), 2);
        const untouched = await db.connection("postgres_admin").from("shop_post_comments").where("id", foreign).firstOrFail();
        assert.equal(untouched.status, "pending");

        const del = await client
            .post("/api/v1/admin/post-comments/bulk")
            .loginAs(staff)
            .json({ action: "delete", ids: [a] });
        del.assertStatus(200);
        assert.isNull(await ShopPostComment.find(a));
        assert.equal(await publicCount(postId), 1);
    });

    test("delete removes the thread and audits", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        const postId = await livePost();
        const root = await comment(postId, { status: "approved" });
        await comment(postId, { parentId: root, status: "approved" });
        (await client.delete(`/api/v1/admin/post-comments/${root}`).loginAs(staff)).assertStatus(204);
        assert.lengthOf(await ShopPostComment.query(), 0);
        assert.equal(await auditCount("post_comments.delete"), 1);
    });

    test("another shop's comments are invisible to the list, show and moderation", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        const foreignPost = await insertForeignPost();
        const foreign = await comment(foreignPost, { tenantId: OTHER_TENANT_ID });
        const list = await client.get("/api/v1/admin/post-comments").loginAs(staff);
        assert.lengthOf(dataOf<AdminComment[]>(list.body()), 0);
        (await client.get(`/api/v1/admin/post-comments/${foreign}`).loginAs(staff)).assertStatus(404);
        (await client.patch(`/api/v1/admin/post-comments/${foreign}`).loginAs(staff).json({ status: "approved" })).assertStatus(
            404,
        );
        (await client.delete(`/api/v1/admin/post-comments/${foreign}`).loginAs(staff)).assertStatus(404);
    });

    test("the per-post switch goes through the post meta form, as a staff change, and a repeat is a no-op", async ({
        client,
        assert,
    }) => {
        const staff = await createMember({ role: "staff" });
        const postId = await livePost();
        const res = await client.patch(`/api/v1/admin/posts/${postId}`).loginAs(staff).json({ comments_enabled: false });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isFalse(dataOf<{ comments_enabled: boolean }>(res.body()).comments_enabled);
        const audits = async () =>
            Number(
                (
                    await db
                        .from("admin_audit_log")
                        .where("action", "posts.update")
                        .where("entity_kind", "shop_post")
                        .count("* as total")
                )[0]!.total,
            );
        assert.equal(await audits(), 1);
        await client.patch(`/api/v1/admin/posts/${postId}`).loginAs(staff).json({ comments_enabled: false });
        assert.equal(await audits(), 1);
    });

    test("the moderation mode is a settings group admins write and staff cannot", async ({ client, assert }) => {
        const admin = await createMember({ role: "admin" });
        const staff = await createMember({ role: "staff" });
        const read = await client.get("/api/v1/admin/settings/blog").loginAs(admin);
        read.assertStatus(200);
        read.assertAgainstApiSpec();
        assert.deepEqual(dataOf<{ values: unknown }>(read.body()).values, { comments_moderation: "hold" });
        (
            await client
                .patch("/api/v1/admin/settings/blog")
                .loginAs(staff)
                .json({ values: { comments_moderation: "publish" } })
        ).assertStatus(403);
        const bad = await client
            .patch("/api/v1/admin/settings/blog")
            .loginAs(admin)
            .json({ values: { comments_moderation: "auto" } });
        bad.assertStatus(422);
    });
});
