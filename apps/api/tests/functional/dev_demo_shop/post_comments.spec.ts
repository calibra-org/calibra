import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { DEMO_POST_COMMENTS, seedDemoPostComments } from "#services/dev_demo_shop/post_comments";
import { createShopper } from "#tests/helpers/account";
import { createMember } from "#tests/helpers/members";
import { insertBarePosts, markPostPublished } from "#tests/helpers/posts";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * The demo blog comments: threads with readers' and the shop's replies under the live demo posts,
 * vote rows that match the counters, the posts' public counts, an idempotent re-run and `replace`.
 */

const admin = () => db.connection("postgres_admin");

/** Two live posts under demo slugs, plus one draft under a third. */
async function demoPosts(): Promise<{ live: number[]; draft: number }> {
    const slugs = Object.keys(DEMO_POST_COMMENTS);
    const ids = await insertBarePosts(3, { prefix: "demo-comments" });
    for (const [i, id] of ids.entries()) await admin().from("shop_posts").where("id", id).update({ slug: slugs[i] });
    await markPostPublished(ids[0]!);
    await markPostPublished(ids[1]!);
    return { live: [ids[0]!, ids[1]!], draft: ids[2]! };
}

test.group("Demo blog comments", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
    });

    test("seeds threads with shop replies and real votes on live posts only; a re-run writes nothing", async ({ assert }) => {
        await createMember({ role: "owner" });
        for (let i = 0; i < 6; i++) await createShopper();
        const { live, draft } = await demoPosts();

        const first = await runInTestTenant(() => seedDemoPostComments());
        assert.equal(first.posts, 2);
        const rows = await admin().from("shop_post_comments").where("tenant_id", TEST_TENANT_ID);
        assert.equal(rows.length, first.comments);
        assert.isFalse(rows.some((row) => Number(row.post_id) === draft));
        assert.isTrue(rows.some((row) => row.is_shop_reply && row.author_user_id !== null));
        assert.isTrue(rows.some((row) => row.status === "pending"));

        for (const row of rows) {
            const votes = await admin().from("shop_post_comment_votes").where("comment_id", row.id);
            assert.equal(row.likes_count, votes.filter((vote) => vote.value === 1).length);
            assert.equal(row.dislikes_count, votes.filter((vote) => vote.value === -1).length);
            assert.isFalse(
                votes.some((vote) => row.customer_id !== null && Number(vote.customer_id) === Number(row.customer_id)),
            );
        }
        for (const postId of live) {
            const approved = rows.filter((row) => Number(row.post_id) === postId && row.status === "approved").length;
            const post = await admin().from("shop_posts").where("id", postId).firstOrFail();
            assert.equal(post.comments_count, approved);
        }

        const again = await runInTestTenant(() => seedDemoPostComments());
        assert.equal(again.comments, 0);
        const replaced = await runInTestTenant(() => seedDemoPostComments({ replace: true }));
        assert.equal(replaced.comments, first.comments);
        assert.lengthOf(await admin().from("shop_post_comments").where("tenant_id", TEST_TENANT_ID), first.comments);
    });

    test("without a staff member the shop's replies are left out", async ({ assert }) => {
        await demoPosts();
        await runInTestTenant(() => seedDemoPostComments());
        const shopReplies = await admin().from("shop_post_comments").where("is_shop_reply", true);
        assert.lengthOf(shopReplies, 0);
    });
});
