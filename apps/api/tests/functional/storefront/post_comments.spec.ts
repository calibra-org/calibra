import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import ShopPostComment from "#models/shop_post_comment";
import ShopPostCommentVote from "#models/shop_post_comment_vote";
import type User from "#models/user";
import { CacheKeys } from "#services/cache_keys";
import { createShopper } from "#tests/helpers/account";
import { dropOtherTenant, ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/composer";
import { createMember } from "#tests/helpers/members";
import { insertBarePosts, insertForeignPost, markPostPublished } from "#tests/helpers/posts";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Blog comments on the storefront: the threaded public list (guests and shoppers), members-only
 * writes, the shop's moderation mode, one reply level, the edit window, votes with a same-value
 * no-op, the pending limit and the per-shopper rate limit, the post's public count on its cached
 * payload, and isolation between shops.
 */

interface CommentBody {
    id: number;
    parent_id: number | null;
    author_name: string | null;
    is_shop_reply: boolean;
    body: string;
    status: "approved" | "pending";
    likes_count: number;
    dislikes_count: number;
    my_vote: 1 | -1 | null;
    mine: boolean;
    can_edit: boolean;
    edited: boolean;
    replies?: CommentBody[];
}

interface ListBody {
    data: CommentBody[];
    pending: CommentBody[];
    meta: { page: number; total: number; last_page: number; comment_count: number; comments_enabled: boolean; sort: string };
}

const listPath = (postId: number) => `/api/v1/storefront/posts/${postId}/comments`;
const onePath = (postId: number, id: number) => `${listPath(postId)}/${id}`;
const votePath = (postId: number, id: number) => `${onePath(postId, id)}/vote`;
const dataOf = <T>(body: unknown) => (body as { data: T }).data;

/** A live post of the test shop; returns its id. */
async function livePost(slug = "comment-post"): Promise<number> {
    const [id] = await insertBarePosts(1, { prefix: slug });
    await markPostPublished(id!);
    return id!;
}

/** The shop's comment moderation mode, through the admin settings route. */
async function setModeration(client: ApiClient, mode: "hold" | "publish"): Promise<void> {
    const admin = await createMember({ role: "admin" });
    const res = await client
        .patch("/api/v1/admin/settings/blog")
        .loginAs(admin)
        .json({ values: { comments_moderation: mode } });
    res.assertStatus(200);
}

async function post(client: ApiClient, user: User, postId: number, body: Record<string, unknown>) {
    return client
        .post(listPath(postId))
        .loginAs(user)
        .json(body as never);
}

/** An approved comment written past the API (fixtures for the list and votes). */
async function approvedComment(
    postId: number,
    opts: { parentId?: number; customerId?: number | null; likes?: number; body?: string; createdAt?: DateTime } = {},
): Promise<number> {
    const now = (opts.createdAt ?? DateTime.utc()).toSQL()!;
    const [row] = (await db
        .connection("postgres_admin")
        .table("shop_post_comments")
        .insert({
            tenant_id: TEST_TENANT_ID,
            post_id: postId,
            parent_id: opts.parentId ?? null,
            customer_id: opts.customerId ?? null,
            author_name: "مهمان",
            body: opts.body ?? "دیدگاه آزمایشی",
            status: "approved",
            likes_count: opts.likes ?? 0,
            created_at: now,
            updated_at: now,
        })
        .returning("id")) as Array<{ id: number }>;
    return Number(row!.id);
}

test.group("Storefront blog comments", (group) => {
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

    test("a guest reads the threads (spec-valid, private) but cannot write: 401 and nothing stored", async ({
        client,
        assert,
    }) => {
        const postId = await livePost();
        const root = await approvedComment(postId);
        await approvedComment(postId, { parentId: root, body: "پاسخ آزمایشی" });
        const res = await client.get(listPath(postId));
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.header("cache-control"), "private, no-store");
        const body = res.body() as ListBody;
        assert.lengthOf(body.data, 1);
        assert.lengthOf(body.data[0]!.replies!, 1);
        assert.isNull(body.data[0]!.my_vote);
        assert.isFalse(body.data[0]!.mine);
        assert.deepEqual(body.pending, []);
        assert.equal(body.meta.total, 1);

        (await client.post(listPath(postId)).json({ body: "سلام دنیا" })).assertStatus(401);
        (await client.put(votePath(postId, root)).json({ value: 1 })).assertStatus(401);
        assert.equal((await ShopPostComment.query()).length, 2);
    });

    test("a post that is not live has no comments (404), and a malformed page is a 422", async ({ client }) => {
        const [hidden] = await insertBarePosts(1, { prefix: "hidden" });
        await markPostPublished(hidden!, false);
        (await client.get(listPath(hidden!))).assertStatus(404);
        const postId = await livePost();
        (await client.get(`${listPath(postId)}?page=0`)).assertStatus(422);
        (await client.get(`${listPath(postId)}?sort=random`)).assertStatus(422);
    });

    test("hold mode (the default): a new comment waits, is shown only to its author, and moves no count", async ({
        client,
        assert,
    }) => {
        const postId = await livePost();
        const { user } = await createShopper();
        const res = await post(client, user, postId, { body: "  این گوشی   عالی است  " });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const created = dataOf<CommentBody>(res.body());
        assert.equal(created.status, "pending");
        assert.equal(created.body, "این گوشی عالی است");
        assert.equal(created.author_name, "Sara Karimi");
        assert.isTrue(created.mine);
        assert.isTrue(created.can_edit);

        const mine = (await client.get(listPath(postId)).loginAs(user)).body() as ListBody;
        assert.lengthOf(mine.data, 0);
        assert.deepEqual(
            mine.pending.map((c) => c.id),
            [created.id],
        );
        const guest = (await client.get(listPath(postId))).body() as ListBody;
        assert.lengthOf(guest.pending, 0);
        const other = (await client.get(listPath(postId)).loginAs((await createShopper()).user)).body() as ListBody;
        assert.lengthOf(other.pending, 0);
        const row = await db.from("shop_posts").where("id", postId).firstOrFail();
        assert.equal(row.comments_count, 0);
    });

    test("publish mode: the comment is live at once, the post's cached payload is busted and counts it", async ({
        client,
        assert,
    }) => {
        await setModeration(client, "publish");
        const postId = await livePost();
        (await client.get(`/api/v1/storefront/posts/${postId}`)).assertStatus(200);
        assert.isTrue(await cache.has({ key: CacheKeys.storefront.post(TEST_TENANT_ID, postId, "fa") }), "warm");
        const { user } = await createShopper();
        const res = await post(client, user, postId, { body: "خیلی مفید بود، ممنون" });
        res.assertStatus(201);
        assert.equal(dataOf<CommentBody>(res.body()).status, "approved");
        const row = await db.from("shop_posts").where("id", postId).firstOrFail();
        assert.equal(row.comments_count, 1);
        const list = (await client.get(listPath(postId))).body() as ListBody;
        assert.equal(list.meta.comment_count, 1);
        assert.isFalse(await cache.has({ key: CacheKeys.storefront.post(TEST_TENANT_ID, postId, "fa") }), "busted");
    });

    test("text is plain: markup and too short are refused with E_COMMENT_TEXT_INVALID", async ({ client, assert }) => {
        const postId = await livePost();
        const { user } = await createShopper();
        const html = await post(client, user, postId, { body: "<script>alert(1)</script>" });
        html.assertStatus(422);
        assert.equal(html.body().errors[0].code, "E_COMMENT_TEXT_INVALID");
        const short = await post(client, user, postId, { body: " ا " });
        short.assertStatus(422);
        assert.equal(short.body().errors[0].reason, "text_too_short");
        assert.equal((await ShopPostComment.query()).length, 0);
    });

    test("a shopper without a profile name must give one", async ({ client, assert }) => {
        const postId = await livePost();
        const { user, customer } = await createShopper();
        customer.merge({ firstName: "", lastName: "" });
        await customer.save();
        const refused = await post(client, user, postId, { body: "سؤالی داشتم" });
        refused.assertStatus(422);
        assert.equal(refused.body().errors[0].code, "E_COMMENT_NAME_REQUIRED");
        const named = await post(client, user, postId, { body: "سؤالی داشتم", author_name: "رضا" });
        named.assertStatus(201);
        assert.equal(dataOf<CommentBody>(named.body()).author_name, "رضا");
    });

    test("one reply level: a reply to a reply lands under the thread root; a pending parent is not found", async ({
        client,
        assert,
    }) => {
        await setModeration(client, "publish");
        const postId = await livePost();
        const root = await approvedComment(postId);
        const reply = await approvedComment(postId, { parentId: root });
        const { user } = await createShopper();
        const res = await post(client, user, postId, { body: "موافقم", parent_id: reply });
        res.assertStatus(201);
        assert.equal(dataOf<CommentBody>(res.body()).parent_id, root);

        await db.connection("postgres_admin").from("shop_post_comments").where("id", root).update({ status: "pending" });
        const hiddenParent = await post(client, user, postId, { body: "موافقم", parent_id: root });
        hiddenParent.assertStatus(404);
        assert.equal(hiddenParent.body().errors[0].code, "E_COMMENT_NOT_FOUND");
    });

    test("a closed post refuses new comments (403) but keeps its approved ones readable", async ({ client, assert }) => {
        const postId = await livePost();
        await approvedComment(postId);
        await db.connection("postgres_admin").from("shop_posts").where("id", postId).update({ comments_enabled: false });
        const { user } = await createShopper();
        const res = await post(client, user, postId, { body: "سلام دنیا" });
        res.assertStatus(403);
        assert.equal(res.body().errors[0].code, "E_COMMENTS_CLOSED");
        const list = (await client.get(listPath(postId))).body() as ListBody;
        assert.isFalse(list.meta.comments_enabled);
        assert.lengthOf(list.data, 1);
    });

    test("the author edits and deletes inside the window; others and late edits are refused", async ({ client, assert }) => {
        await setModeration(client, "publish");
        const postId = await livePost();
        const { user } = await createShopper();
        const id = dataOf<CommentBody>((await post(client, user, postId, { body: "نسخهٔ اول" })).body()).id;

        const same = await client.patch(onePath(postId, id)).loginAs(user).json({ body: "نسخهٔ اول" });
        same.assertStatus(200);
        assert.isFalse(dataOf<CommentBody>(same.body()).edited, "the same text is a no-op");

        const edited = await client.patch(onePath(postId, id)).loginAs(user).json({ body: "نسخهٔ دوم" });
        edited.assertStatus(200);
        edited.assertAgainstApiSpec();
        assert.isTrue(dataOf<CommentBody>(edited.body()).edited);
        assert.equal(dataOf<CommentBody>(edited.body()).status, "approved", "publish mode keeps it live");

        const stranger = (await createShopper()).user;
        const foreign = await client.patch(onePath(postId, id)).loginAs(stranger).json({ body: "دست‌کاری" });
        foreign.assertStatus(403);
        assert.equal(foreign.body().errors[0].code, "E_COMMENT_NOT_OWN");

        await db
            .connection("postgres_admin")
            .from("shop_post_comments")
            .where("id", id)
            .update({ created_at: DateTime.utc().minus({ minutes: 16 }).toSQL()! });
        const late = await client.delete(onePath(postId, id)).loginAs(user);
        late.assertStatus(409);
        assert.equal(late.body().errors[0].code, "E_COMMENT_EDIT_WINDOW");

        const fresh = dataOf<CommentBody>((await post(client, user, postId, { body: "برای حذف" })).body()).id;
        (await client.delete(onePath(postId, fresh)).loginAs(user)).assertStatus(204);
        assert.isNull(await ShopPostComment.find(fresh));
    });

    test("in hold mode an edit sends an approved comment back to the moderators", async ({ client, assert }) => {
        const postId = await livePost();
        const { user, customer } = await createShopper();
        const id = await approvedComment(postId, { customerId: Number(customer.id) });
        await db.connection("postgres_admin").from("shop_posts").where("id", postId).update({ comments_count: 1 });
        const res = await client.patch(onePath(postId, id)).loginAs(user).json({ body: "متن تازه" });
        res.assertStatus(200);
        assert.equal(dataOf<CommentBody>(res.body()).status, "pending");
        const row = await db.from("shop_posts").where("id", postId).firstOrFail();
        assert.equal(row.comments_count, 0);
    });

    test("votes: like counts once, the same vote is a no-op, switching and clearing move the counters", async ({
        client,
        assert,
    }) => {
        const postId = await livePost();
        const id = await approvedComment(postId);
        const { user } = await createShopper();
        const liked = await client.put(votePath(postId, id)).loginAs(user).json({ value: 1 });
        liked.assertStatus(200);
        liked.assertAgainstApiSpec();
        assert.include(dataOf<CommentBody>(liked.body()), { likes_count: 1, my_vote: 1 });
        const before = await ShopPostCommentVote.query().where("comment_id", id).firstOrFail();

        const again = await client.put(votePath(postId, id)).loginAs(user).json({ value: 1 });
        assert.include(dataOf<CommentBody>(again.body()), { likes_count: 1, my_vote: 1 });
        const after = await ShopPostCommentVote.query().where("comment_id", id).firstOrFail();
        assert.equal(after.updatedAt.toISO(), before.updatedAt.toISO(), "no write on a same-value vote");

        const switched = await client.put(votePath(postId, id)).loginAs(user).json({ value: -1 });
        assert.include(dataOf<CommentBody>(switched.body()), { likes_count: 0, dislikes_count: 1, my_vote: -1 });
        const cleared = await client.delete(votePath(postId, id)).loginAs(user);
        cleared.assertStatus(200);
        assert.include(dataOf<CommentBody>(cleared.body()), { likes_count: 0, dislikes_count: 0, my_vote: null });
        assert.lengthOf(await ShopPostCommentVote.query(), 0);

        const list = (await client.get(listPath(postId)).loginAs(user)).body() as ListBody;
        assert.isNull(list.data[0]!.my_vote);
    });

    test("no vote on your own comment, nor on one that is not approved", async ({ client, assert }) => {
        const postId = await livePost();
        const { user, customer } = await createShopper();
        const own = await approvedComment(postId, { customerId: Number(customer.id) });
        const res = await client.put(votePath(postId, own)).loginAs(user).json({ value: 1 });
        res.assertStatus(403);
        assert.equal(res.body().errors[0].code, "E_COMMENT_VOTE_OWN");
        const other = await approvedComment(postId);
        await db.connection("postgres_admin").from("shop_post_comments").where("id", other).update({ status: "spam" });
        (await client.put(votePath(postId, other)).loginAs(user).json({ value: 1 })).assertStatus(404);
    });

    test("sort=top orders threads by likes; pages hold ten threads", async ({ client, assert }) => {
        const postId = await livePost();
        const old = await approvedComment(postId, { likes: 9, createdAt: DateTime.utc().minus({ days: 2 }) });
        for (let i = 0; i < 10; i++) await approvedComment(postId, { createdAt: DateTime.utc().minus({ minutes: i }) });
        const top = (await client.get(`${listPath(postId)}?sort=top`)).body() as ListBody;
        assert.equal(top.data[0]!.id, old);
        const newest = (await client.get(listPath(postId))).body() as ListBody;
        assert.lengthOf(newest.data, 10);
        assert.equal(newest.meta.last_page, 2);
        const second = (await client.get(`${listPath(postId)}?page=2`)).body() as ListBody;
        assert.deepEqual(
            second.data.map((c) => c.id),
            [old],
        );
    });

    test("hold mode caps a shopper at five waiting comments (429)", async ({ client, assert }) => {
        const postId = await livePost();
        const { user } = await createShopper();
        for (let i = 0; i < 5; i++) (await post(client, user, postId, { body: `دیدگاه شمارهٔ ${i}` })).assertStatus(201);
        const sixth = await post(client, user, postId, { body: "دیدگاه ششم" });
        sixth.assertStatus(429);
        assert.equal(sixth.body().errors[0].code, "E_COMMENT_PENDING_LIMIT");
    });

    test("writes are rate limited per shopper (six a minute)", async ({ client }) => {
        await setModeration(client, "publish");
        const postId = await livePost();
        const { user } = await createShopper();
        for (let i = 0; i < 6; i++) (await post(client, user, postId, { body: `پیام شمارهٔ ${i}` })).assertStatus(201);
        (await post(client, user, postId, { body: "پیام هفتم" })).assertStatus(429);
    });

    test("another shop's post and comments are invisible", async ({ client, assert }) => {
        const foreign = await insertForeignPost();
        await markPostPublished(foreign);
        await db.connection("postgres_admin").table("shop_post_comments").insert({
            tenant_id: OTHER_TENANT_ID,
            post_id: foreign,
            author_name: "بیگانه",
            body: "دیدگاه فروشگاه دیگر",
            status: "approved",
        });
        (await client.get(listPath(foreign))).assertStatus(404);
        const { user } = await createShopper();
        (await post(client, user, foreign, { body: "سلام دنیا" })).assertStatus(404);
        assert.equal(
            (await db.connection("postgres_admin").from("shop_post_comments").where("tenant_id", TEST_TENANT_ID)).length,
            0,
        );
    });

    test("cards and the post payload carry the public count and the switch", async ({ client, assert }) => {
        const postId = await livePost();
        await approvedComment(postId);
        await db.connection("postgres_admin").from("shop_posts").where("id", postId).update({ comments_count: 1 });
        const res = await client.get(`/api/v1/storefront/posts/${postId}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.include(dataOf<{ comment_count: number; comments_enabled: boolean }>(res.body()), {
            comment_count: 1,
            comments_enabled: true,
        });
    });
});
