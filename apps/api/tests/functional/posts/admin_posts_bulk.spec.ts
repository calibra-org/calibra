import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { dropOtherTenant, ensureOtherTenant, useTemplate } from "#tests/helpers/composer";
import { createMember } from "#tests/helpers/members";
import { errorCode } from "#tests/helpers/pages";
import {
    createWrittenPost,
    insertForeignPost,
    insertPostCategory,
    insertPostTag,
    markPostPublished,
    postAuditCount,
    publishPostApi,
} from "#tests/helpers/posts";

/**
 * Bulk actions on posts (blog spec §3.2.4) and the pinned-post order: per-item results inside
 * savepoints, the `posts.publish` checks per item for staff, the 100-id cap, and the drag-and-drop
 * pin reorder (publishers only).
 */

interface BulkItem {
    id: number;
    ok: boolean;
    changed: boolean;
    code: string | null;
    fields: string[];
}
interface BulkResult {
    action: string;
    results: BulkItem[];
    succeeded: number;
    failed: number;
}

const bulkOf = (body: unknown) => (body as { data: BulkResult }).data;

test.group("Admin posts bulk", (group) => {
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

    test("an admin publishes, hides, trashes and restores in bulk; each item reports its own outcome", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ role: "admin", displayName: "مدیر" });
        const a = await createWrittenPost(client, owner, "یک");
        const b = await createWrittenPost(client, owner, "دو");
        const empty = (await createWrittenPost(client, owner, "سه", "")).id;
        const foreign = await insertForeignPost();

        const published = await client
            .post("/api/v1/admin/posts/bulk")
            .loginAs(owner)
            .json({ action: "publish", ids: [b.id, a.id, empty, foreign] });
        published.assertStatus(200);
        published.assertAgainstApiSpec();
        const result = bulkOf(published.body());
        assert.deepEqual(
            result.results.map((item) => [item.id, item.ok, item.code]),
            [
                [b.id, true, null],
                [a.id, true, null],
                [empty, false, "E_POST_NOT_PUBLISHABLE"],
                [foreign, false, "E_POST_NOT_FOUND"],
            ],
        );
        assert.equal(result.succeeded, 2);
        assert.equal(result.failed, 2);
        const live = await db.from("shop_posts").whereIn("id", [a.id, b.id]).whereNotNull("published_version_id").count("* as n");
        assert.equal(Number(live[0]!.n), 2);

        const hidden = await client
            .post("/api/v1/admin/posts/bulk")
            .loginAs(owner)
            .json({ action: "unpublish", ids: [a.id, b.id] });
        assert.isTrue(bulkOf(hidden.body()).results.every((item) => item.ok && item.changed));
        const again = await client
            .post("/api/v1/admin/posts/bulk")
            .loginAs(owner)
            .json({ action: "unpublish", ids: [a.id] });
        assert.deepInclude(bulkOf(again.body()).results[0]!, { ok: true, changed: false });

        const trashed = await client
            .post("/api/v1/admin/posts/bulk")
            .loginAs(owner)
            .json({ action: "trash", ids: [a.id] });
        assert.isTrue(bulkOf(trashed.body()).results[0]!.ok);
        const deleteLive = await client
            .post("/api/v1/admin/posts/bulk")
            .loginAs(owner)
            .json({ action: "delete", ids: [b.id] });
        assert.equal(bulkOf(deleteLive.body()).results[0]!.code, "E_POST_NOT_TRASHED");
        const restored = await client
            .post("/api/v1/admin/posts/bulk")
            .loginAs(owner)
            .json({ action: "restore", ids: [a.id] });
        assert.isTrue(bulkOf(restored.body()).results[0]!.ok);
        assert.isAtLeast(await postAuditCount("posts.trash"), 1);
    });

    test("staff: publish items are refused per item; live posts need posts.publish, drafts do not", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ role: "admin" });
        const staff = await createMember({ role: "staff" });
        const draft = await createWrittenPost(client, staff, "پیش‌نویس");
        const live = await createWrittenPost(client, owner, "زنده");
        (await publishPostApi(client, owner, live.id, { base_revision: live.revision })).assertStatus(200);
        const category = await insertPostCategory("news");

        const publish = await client
            .post("/api/v1/admin/posts/bulk")
            .loginAs(staff)
            .json({ action: "publish", ids: [draft.id] });
        publish.assertStatus(200);
        assert.deepInclude(bulkOf(publish.body()).results[0]!, { ok: false, code: "E_FORBIDDEN_CAPABILITY" });

        const add = await client
            .post("/api/v1/admin/posts/bulk")
            .loginAs(staff)
            .json({ action: "add_category", ids: [draft.id, live.id], category_id: category });
        const [draftItem, liveItem] = bulkOf(add.body()).results;
        assert.deepInclude(draftItem!, { ok: true, changed: true });
        assert.deepInclude(liveItem!, { ok: false, code: "E_FORBIDDEN_CAPABILITY" });
        assert.include(liveItem!.fields, "category_ids");

        const trash = await client
            .post("/api/v1/admin/posts/bulk")
            .loginAs(staff)
            .json({ action: "trash", ids: [live.id, draft.id] });
        assert.deepEqual(
            bulkOf(trash.body()).results.map((item) => item.ok),
            [false, true],
        );
    });

    test("add_tag needs a tag of this shop; ids are capped at 100", async ({ client, assert }) => {
        const owner = await createMember({ role: "admin" });
        const post = await createWrittenPost(client, owner, "برچسب");
        const missing = await client
            .post("/api/v1/admin/posts/bulk")
            .loginAs(owner)
            .json({ action: "add_tag", ids: [post.id] });
        missing.assertStatus(422);
        assert.equal(errorCode(missing.body()), "E_POST_TAG_NOT_FOUND");

        const tag = await insertPostTag("phones");
        const tagged = await client
            .post("/api/v1/admin/posts/bulk")
            .loginAs(owner)
            .json({ action: "add_tag", ids: [post.id], tag_id: tag });
        assert.deepInclude(bulkOf(tagged.body()).results[0]!, { ok: true, changed: true });

        const tooMany = await client
            .post("/api/v1/admin/posts/bulk")
            .loginAs(owner)
            .json({ action: "trash", ids: Array.from({ length: 101 }, (_, index) => index + 1) });
        tooMany.assertStatus(422);
        (await client.post("/api/v1/admin/posts/bulk").json({ action: "trash", ids: [post.id] })).assertStatus(401);
    });

    test("pins reorder: a publisher drags the pinned order; staff get 403; a wrong set is 422", async ({ client, assert }) => {
        const owner = await createMember({ role: "admin" });
        const staff = await createMember({ role: "staff" });
        const ids: number[] = [];
        for (const title of ["الف", "ب", "پ"]) {
            const post = await createWrittenPost(client, owner, title);
            await markPostPublished(post.id);
            const pinned = await client.patch(`/api/v1/admin/posts/${post.id}`).loginAs(owner).json({ pinned: true });
            pinned.assertStatus(200);
            ids.push(post.id);
        }
        const order = [ids[2]!, ids[0]!, ids[1]!];

        const refused = await client.post("/api/v1/admin/posts/pins/reorder").loginAs(staff).json({ ids: order });
        refused.assertStatus(403);
        assert.equal(errorCode(refused.body()), "E_ROLE_REQUIRED");

        const wrong = await client
            .post("/api/v1/admin/posts/pins/reorder")
            .loginAs(owner)
            .json({ ids: [ids[0]!] });
        wrong.assertStatus(422);

        const moved = await client.post("/api/v1/admin/posts/pins/reorder").loginAs(owner).json({ ids: order });
        moved.assertStatus(200);
        moved.assertAgainstApiSpec();
        assert.deepEqual(
            (moved.body() as { data: Array<{ id: number }> }).data.map((post) => post.id),
            order,
        );
        assert.equal(await postAuditCount("posts.pin_reorder"), 1);
        await client.post("/api/v1/admin/posts/pins/reorder").loginAs(owner).json({ ids: order });
        assert.equal(await postAuditCount("posts.pin_reorder"), 1, "the same order is a no-op");
    });
});
