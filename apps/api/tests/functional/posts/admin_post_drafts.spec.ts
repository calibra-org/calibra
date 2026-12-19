import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { samplePostDocument } from "@raayti/composer/post";
import { DateTime } from "luxon";
// @ts-expect-error -- pg ships no types and @types/pg is not a dependency; the test only patches Client.prototype.query
import pg from "pg";

import { storefrontConfig } from "#config/storefront";
import Collection from "#models/collection";
import CollectionTranslation from "#models/collection_translation";
import type User from "#models/user";
import { mintPostPreviewToken, verifyPostPreviewToken } from "#services/posts/post_preview";
import { publishDuePosts } from "#services/posts/scheduled_publish";
import { createProduct } from "#tests/functional/catalog/helpers";
import {
    createForeignImage,
    createImage,
    dropOtherTenant,
    ensureOtherTenant,
    OTHER_TENANT_ID,
    useTemplate,
} from "#tests/helpers/composer";
import { createGrant, grantRequest, resetMcp } from "#tests/helpers/mcp";
import { createMember } from "#tests/helpers/members";
import { errorCode } from "#tests/helpers/pages";
import {
    type AdminPostBody,
    createPostApi,
    createWrittenPost,
    type PostDraftResult,
    postAuditCount,
    publishPostApi,
    savePostDraft,
    textDocument,
} from "#tests/helpers/posts";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * The post body routes (blog spec §3.2.2, §3.4, §3.8, §3.16): draft autosave with the title as
 * draft content, no-op saves, stale revisions, document and tenant checks, publish and its version
 * snapshot, the `posts.publish` gate on every publish-family route (staff and AI connections),
 * schedule and the scheduled job, versions with the block diff, restore, discard, visibility and the
 * preview token.
 */

type Client = Parameters<typeof createPostApi>[0];

interface PublishResult {
    post: AdminPostBody & { reading_minutes: number | null; published_at: string | null; content_updated_at: string | null };
    version: { id: number; number: number; source: string; title: { fa: string; en?: string }; is_current: boolean } | null;
}

const draftOf = (body: unknown) => (body as { data: PostDraftResult }).data;
const publishOf = (body: unknown) => (body as { data: PublishResult }).data;
const postOf = (body: unknown) => (body as { data: AdminPostBody & { revision: number; document: unknown } }).data;
const issuesOf = (body: unknown) =>
    ((body as { errors: Array<{ issues?: Array<{ code: string; path: string }> }> }).errors[0]?.issues ?? []).map(
        (issue) => `${issue.code}@${issue.path}`,
    );

const staffMember = () => createMember({ role: "staff", displayName: "نویسنده" });
const adminMember = () => createMember({ role: "admin", displayName: "مدیر" });

async function revisionOf(client: Client, user: User, id: number): Promise<number> {
    const res = await client.get(`/api/v1/admin/posts/${id}`).loginAs(user);
    return postOf(res.body()).revision;
}

/** Real rows for every reference `samplePostDocument` makes. */
async function sampleWithRows() {
    const images = await Promise.all(["a", "b", "c"].map((name) => createImage(`post-${name}`)));
    const products = [];
    for (const name of ["گوشی", "قاب", "شارژر"]) products.push(await createProduct({ fa: { name }, en: { name: "P" } }));
    const collection = await Collection.create({
        slug: "post-picks",
        type: "manual",
        rules: {},
        imageMediaId: null,
        isPublic: true,
        showOnHome: false,
        position: 0,
    });
    await CollectionTranslation.create({ collectionId: collection.id, locale: "fa", title: "منتخب", description: null });
    const productIds = products.map((product) => Number(product.id)) as [number, number, number];
    const document = samplePostDocument({
        media: images.map((image) => Number(image.id)) as [number, number, number],
        products: productIds,
        collection: Number(collection.id),
    });
    return { document, productIds };
}

/**
 * Counts queries sent to a pg client that is still running another one (pg warns "client.query()
 * when the client is already executing a query"): the request transaction is one connection, so
 * parallel lookups on it queue up instead of running and pg 9 will refuse them.
 */
async function overlappingQueries(run: () => Promise<void>): Promise<number> {
    const proto = (pg as { Client: { prototype: unknown } }).Client.prototype as { query: (...args: unknown[]) => unknown };
    const original = proto.query;
    let overlaps = 0;
    proto.query = function (this: { _activeQuery: unknown; _queryQueue: unknown[] }, ...args: unknown[]) {
        if (this._activeQuery || this._queryQueue.length > 0) overlaps += 1;
        return original.apply(this, args);
    };
    try {
        await run();
    } finally {
        proto.query = original;
    }
    return overlaps;
}

test.group("Admin post drafts", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await ensureOtherTenant();
        await useTemplate("bazaar");
        await resetMcp();
        storefrontConfig.postPreview.secret = null;
    });
    group.teardown(async () => {
        storefrontConfig.postPreview.secret = null;
        await useTemplate("default");
        await dropOtherTenant();
    });

    test("staff save the draft body and title: revision bumps, a repeat is a no-op, a stale base is 409", async ({
        client,
        assert,
    }) => {
        const staff = await staffMember();
        const created = await createPostApi(client, staff, { title: { fa: "نوشته" } });
        (await savePostDraft(client, staff, created.id, { base_revision: 1, document: textDocument("x") })).assertStatus(200);

        const first = await savePostDraft(client, staff, created.id, {
            base_revision: 2,
            document: textDocument(" متن  با فاصله "),
            title: { fa: "عنوان تازه", en: "Fresh title" },
        });
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        const saved = draftOf(first.body());
        assert.equal(saved.revision, 3);
        assert.isTrue(saved.changed);
        assert.deepEqual(saved.title, { fa: "عنوان تازه", en: "Fresh title" });
        assert.isNotNull(saved.saved_at);
        assert.equal(
            (saved.document.content[0] as { content: Array<{ text: string }> }).content[0]!.text,
            " متن  با فاصله ",
            "rich text keeps its edge spaces",
        );

        const repeat = await savePostDraft(client, staff, created.id, {
            base_revision: 3,
            document: textDocument(" متن  با فاصله "),
            title: { fa: "عنوان تازه" },
        });
        repeat.assertStatus(200);
        assert.deepInclude(draftOf(repeat.body()), { revision: 3, changed: false, saved_at: saved.saved_at });

        const stale = await savePostDraft(client, staff, created.id, { base_revision: 2, document: textDocument("y") });
        stale.assertStatus(409);
        assert.equal(errorCode(stale.body()), "E_POST_STALE");
        assert.deepInclude((stale.body() as { errors: Array<Record<string, unknown>> }).errors[0], {
            revision: 3,
            updated_by: Number(staff.id),
            updated_by_name: "نویسنده",
        });

        const detail = await client.get(`/api/v1/admin/posts/${created.id}`).loginAs(staff);
        assert.deepEqual(postOf(detail.body()).title, { fa: "عنوان تازه", en: "Fresh title" });
        assert.equal(await postAuditCount("posts.draft"), 0, "autosave is never audited");

        const cleared = await savePostDraft(client, staff, created.id, {
            base_revision: 3,
            document: textDocument(" متن  با فاصله "),
            title: { en: null },
        });
        assert.deepEqual(draftOf(cleared.body()).title, { fa: "عنوان تازه" });
    });

    test("a never-published post's slug follows its title until it is chosen by hand or the post is published", async ({
        client,
        assert,
    }) => {
        const owner = await adminMember();
        const created = await createPostApi(client, owner, { title: { fa: "نوشتهٔ بی‌عنوان" } });
        const first = await savePostDraft(client, owner, created.id, {
            base_revision: 1,
            document: textDocument("متن"),
            title: { fa: "راهنمای انتخاب هدفون" },
        });
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        assert.equal(draftOf(first.body()).slug, "راهنمای-انتخاب-هدفون");
        const rows = await db.from("shop_post_slugs").where("post_id", created.id).select("slug");
        assert.deepEqual(
            rows.map((row: { slug: string }) => row.slug),
            ["راهنمای-انتخاب-هدفون"],
            "the unpublished address is dropped, not kept as a redirect",
        );

        const other = await createPostApi(client, owner, { title: { fa: "بی‌نام" }, slug: "دستی" });
        const manual = await savePostDraft(client, owner, other.id, {
            base_revision: 1,
            document: textDocument("متن"),
            title: { fa: "عنوان واقعی" },
        });
        assert.equal(draftOf(manual.body()).slug, "دستی", "a hand-picked slug stays");

        (await publishPostApi(client, owner, created.id, { base_revision: 2 })).assertStatus(200);
        const after = await savePostDraft(client, owner, created.id, {
            base_revision: 2,
            document: textDocument("متن"),
            title: { fa: "عنوانی دیگر" },
        });
        assert.equal(draftOf(after.body()).slug, "راهنمای-انتخاب-هدفون", "a published post keeps its address");
    });

    test("the draft refuses invalid bodies with paths, oversized ones, markup titles and another shop's rows", async ({
        client,
        assert,
    }) => {
        const staff = await staffMember();
        const created = await createPostApi(client, staff, { title: { fa: "نوشته" } });

        const unknown = await savePostDraft(client, staff, created.id, {
            base_revision: 1,
            document: { type: "doc", content: [{ type: "paragraph" }, { type: "iframe", attrs: { src: "x" } }] },
        });
        unknown.assertStatus(422);
        assert.equal(errorCode(unknown.body()), "E_POST_INVALID");
        assert.include(issuesOf(unknown.body()), "E_POST_NODE_UNKNOWN@content.1");

        const script = await savePostDraft(client, staff, created.id, {
            base_revision: 1,
            document: textDocument("<script>alert(1)</script>"),
        });
        script.assertStatus(422);
        assert.include(issuesOf(script.body()), "E_POST_TEXT_HTML@content.0.content.0.text");

        const huge = await savePostDraft(client, staff, created.id, {
            base_revision: 1,
            document: {
                type: "doc",
                content: Array.from({ length: 450 }, () => ({
                    type: "paragraph",
                    content: [{ type: "text", text: "م".repeat(500) }],
                })),
            },
        });
        huge.assertStatus(413);
        assert.equal(errorCode(huge.body()), "E_POST_TOO_LARGE");

        const markup = await savePostDraft(client, staff, created.id, {
            base_revision: 1,
            document: textDocument("x"),
            title: { fa: "<b>عنوان</b>" },
        });
        markup.assertStatus(422);

        const foreignImage = await createForeignImage();
        const foreign = await savePostDraft(client, staff, created.id, {
            base_revision: 1,
            document: {
                type: "doc",
                content: [
                    { type: "image", attrs: { media_id: foreignImage, alt: "x", size: "full", align: "center" } },
                    { type: "productCard", attrs: { product_id: 999999, layout: "compact" } },
                    {
                        type: "paragraph",
                        content: [
                            {
                                type: "text",
                                text: "پیوند",
                                marks: [{ type: "link", attrs: { link: { v: 1, kind: "product", id: 999998 } } }],
                            },
                        ],
                    },
                ],
            },
        });
        foreign.assertStatus(422);
        assert.sameMembers(issuesOf(foreign.body()), [
            "E_POST_MEDIA_NOT_FOUND@content.0.attrs.media_id",
            "E_POST_PRODUCT_NOT_FOUND@content.1.attrs.product_id",
            "E_POST_LINK_NOT_FOUND@content.2.content.0.marks.0.attrs.link",
        ]);
        assert.equal(await revisionOf(client, staff, created.id), 1, "nothing was written");
    });

    test("publish: version 1 snapshots body and title, shows the post; an identical republish writes nothing", async ({
        client,
        assert,
    }) => {
        const owner = await adminMember();
        const { document, productIds } = await sampleWithRows();
        const created = await createPostApi(client, owner, { title: { fa: "راهنمای خرید" } });
        const saved = await savePostDraft(client, owner, created.id, {
            base_revision: 1,
            document,
            title: { en: "Buying guide" },
        });
        saved.assertStatus(200);
        assert.equal(draftOf(saved.body()).warnings.length, 0);

        const published = await publishPostApi(client, owner, created.id, { base_revision: 2, note: "اولین" });
        published.assertStatus(200);
        published.assertAgainstApiSpec();
        const result = publishOf(published.body());
        assert.equal(result.version!.number, 1);
        assert.equal(result.version!.source, "publish");
        assert.deepEqual(result.version!.title, { fa: "راهنمای خرید", en: "Buying guide" });
        assert.isTrue(result.version!.is_current);
        assert.equal(result.post.display_status, "published");
        assert.isTrue(result.post.visible);
        assert.isFalse(result.post.has_unpublished_changes);
        assert.isNotNull(result.post.published_at);
        assert.isNull(result.post.content_updated_at);

        const row = await db.from("shop_post_versions").where("post_id", created.id).firstOrFail();
        assert.equal(row.title_fa, "راهنمای خرید");
        assert.equal(row.title_en, "Buying guide");
        assert.isTrue(row.has_en);
        assert.equal(row.author_name, "مدیر");
        assert.isAbove(row.word_count, 10);
        assert.isAtLeast(row.reading_minutes, 1);
        assert.isString(row.excerpt_auto_fa);
        assert.sameMembers((row.product_ids as Array<string | number>).map(Number), productIds);
        assert.equal(await postAuditCount("posts.publish"), 1);

        const again = await publishPostApi(client, owner, created.id, { base_revision: 2 });
        again.assertStatus(200);
        assert.equal(publishOf(again.body()).version!.number, 1, "identical republish answers the live version");
        assert.equal(await postAuditCount("posts.publish"), 1);
        const versions = await db.from("shop_post_versions").where("post_id", created.id).count("* as total");
        assert.equal(Number(versions[0]!.total), 1);

        const retitled = await savePostDraft(client, owner, created.id, {
            base_revision: 2,
            document,
            title: { fa: "راهنمای خرید ۲" },
        });
        assert.isTrue(draftOf(retitled.body()).has_unpublished_changes, "the title is draft content");
        const second = await publishPostApi(client, owner, created.id, { base_revision: 3 });
        assert.equal(publishOf(second.body()).version!.number, 2);
        assert.isNotNull(publishOf(second.body()).post.content_updated_at);
        assert.deepEqual(publishOf(second.body()).post.live!.title, { fa: "راهنمای خرید ۲", en: "Buying guide" });
    });

    test("save, publish and read run their lookups one at a time on the request transaction", async ({ client, assert }) => {
        const owner = await adminMember();
        const { document } = await sampleWithRows();
        const created = await createPostApi(client, owner, { title: { fa: "راهنمای خرید" } });
        const overlaps = await overlappingQueries(async () => {
            (await savePostDraft(client, owner, created.id, { base_revision: 1, document })).assertStatus(200);
            (await publishPostApi(client, owner, created.id, { base_revision: 2 })).assertStatus(200);
            (await client.get(`/api/v1/admin/posts/${created.id}`).loginAs(owner)).assertStatus(200);
            (await client.get("/api/v1/admin/posts").loginAs(owner)).assertStatus(200);
            (await client.get("/api/v1/admin/post-categories").loginAs(owner)).assertStatus(200);
        });
        assert.equal(overlaps, 0);
    });

    test("publish is refused without a Persian title, with an empty body or a stale revision", async ({ client, assert }) => {
        const owner = await adminMember();
        const created = await createPostApi(client, owner, { title: { fa: "خالی" } });
        const empty = await publishPostApi(client, owner, created.id, { base_revision: 1 });
        empty.assertStatus(422);
        assert.equal(errorCode(empty.body()), "E_POST_NOT_PUBLISHABLE");
        assert.include(issuesOf(empty.body()), "E_POST_BODY_REQUIRED@content");

        (
            await savePostDraft(client, owner, created.id, { base_revision: 1, document: textDocument("x"), title: { fa: "" } })
        ).assertStatus(200);
        const untitled = await publishPostApi(client, owner, created.id, { base_revision: 2 });
        untitled.assertStatus(422);
        assert.equal(errorCode(untitled.body()), "E_POST_TITLE_REQUIRED");

        const stale = await publishPostApi(client, owner, created.id, { base_revision: 1 });
        stale.assertStatus(409);
        assert.equal(errorCode(stale.body()), "E_POST_STALE");
    });

    test("staff get 403 on every publish-family route; AI connections are refused by the gate", async ({ client, assert }) => {
        const staff = await staffMember();
        const owner = await adminMember();
        const { id, revision } = await createWrittenPost(client, owner, "نوشته");
        (await publishPostApi(client, owner, id, { base_revision: revision })).assertStatus(200);
        const version = await db.from("shop_post_versions").where("post_id", id).firstOrFail();

        const routes: Array<["post" | "delete", string, object]> = [
            ["post", `/api/v1/admin/posts/${id}/publish`, { base_revision: revision }],
            ["delete", `/api/v1/admin/posts/${id}/schedule`, {}],
            ["post", `/api/v1/admin/posts/${id}/visibility`, { visible: false }],
            ["post", `/api/v1/admin/posts/${id}/versions/${version.id}/restore`, { base_revision: revision }],
            ["post", "/api/v1/admin/posts/pins/reorder", { ids: [] }],
        ];
        const grant = await createGrant(owner);
        for (const [method, url, body] of routes) {
            const res = await client[method](url)
                .loginAs(staff)
                .json(body as never);
            res.assertStatus(403);
            assert.equal(errorCode(res.body()), "E_ROLE_REQUIRED", url);
            const ai = await grantRequest(client, method, url, grant).json(body as never);
            ai.assertStatus(403);
            assert.equal(errorCode(ai.body()), "E_MCP_ROUTE_FORBIDDEN", url);
        }
        const drafts = await savePostDraft(client, staff, id, { base_revision: revision, document: textDocument("staff") });
        drafts.assertStatus(200);
    });

    test("schedule: future only, at most a year ahead; the job publishes due posts and drops unpublishable ones", async ({
        client,
        assert,
    }) => {
        const owner = await adminMember();
        const { id, revision } = await createWrittenPost(client, owner, "زمان‌بندی");
        for (const publishAt of [
            DateTime.utc().minus({ minutes: 5 }).toISO()!,
            DateTime.utc().plus({ days: 400 }).toISO()!,
            "2030-01-01T10:00:00",
        ]) {
            const refused = await publishPostApi(client, owner, id, { base_revision: revision, publish_at: publishAt });
            refused.assertStatus(422);
            assert.equal(errorCode(refused.body()), "E_POST_SCHEDULE_INVALID", publishAt);
        }

        const when = DateTime.utc().plus({ hours: 2 });
        const scheduled = await publishPostApi(client, owner, id, { base_revision: revision, publish_at: when.toISO()! });
        scheduled.assertStatus(200);
        assert.isNull(publishOf(scheduled.body()).version);
        assert.equal(publishOf(scheduled.body()).post.display_status, "scheduled");
        assert.equal(await postAuditCount("posts.schedule"), 1);

        assert.equal(await publishDuePosts(new Date()), 0, "not due yet");
        assert.equal(await publishDuePosts(when.plus({ minutes: 1 }).toJSDate()), 1);
        const live = await client.get(`/api/v1/admin/posts/${id}`).loginAs(owner);
        assert.equal(postOf(live.body()).display_status, "published");
        const version = await db.from("shop_post_versions").where("post_id", id).firstOrFail();
        assert.equal(version.source, "schedule");
        const audit = await db.from("admin_audit_log").where("action", "posts.publish").orderBy("id", "desc").firstOrFail();
        assert.equal(audit.payload.source, "schedule");

        const other = await createWrittenPost(client, owner, "دومی");
        (
            await publishPostApi(client, owner, other.id, { base_revision: other.revision, publish_at: when.toISO()! })
        ).assertStatus(200);
        const cancelled = await client.delete(`/api/v1/admin/posts/${other.id}/schedule`).loginAs(owner);
        cancelled.assertStatus(200);
        cancelled.assertAgainstApiSpec();
        assert.equal(postOf(cancelled.body()).display_status, "draft");
        assert.equal(await postAuditCount("posts.unschedule"), 1);

        (
            await publishPostApi(client, owner, other.id, { base_revision: other.revision, publish_at: when.toISO()! })
        ).assertStatus(200);
        await db
            .from("shop_posts")
            .where("id", other.id)
            .update({ scheduled_titles: JSON.stringify({ fa: "", en: null }) });
        assert.equal(await publishDuePosts(when.plus({ minutes: 1 }).toJSDate()), 0);
        const dropped = await db.from("shop_posts").where("id", other.id).firstOrFail();
        assert.isNull(dropped.scheduled_publish_at, "an unpublishable post loses its schedule");
        assert.isNull(dropped.published_version_id);

        const failing = await createWrittenPost(client, owner, "خرابی");
        (
            await publishPostApi(client, owner, failing.id, { base_revision: failing.revision, publish_at: when.toISO()! })
        ).assertStatus(200);
        await db
            .from("shop_posts")
            .where("id", failing.id)
            .update({ scheduled_document: JSON.stringify({ type: "doc", content: [{ type: "productCard" }] }) });
        assert.equal(await publishDuePosts(when.plus({ minutes: 1 }).toJSDate()), 0);
        const retried = await db.from("shop_posts").where("id", failing.id).firstOrFail();
        assert.isNotNull(retried.scheduled_publish_at, "a failing post keeps its schedule within the hour");
        assert.equal(await publishDuePosts(when.plus({ hours: 2 }).toJSDate()), 0);
        const givenUp = await db.from("shop_posts").where("id", failing.id).firstOrFail();
        assert.isNull(givenUp.scheduled_publish_at, "a post still failing an hour late loses its schedule");
        assert.isNull(givenUp.published_version_id);
    });

    test("a scheduled publish uses the titles of the moment it was scheduled, not later draft edits by staff or AI", async ({
        client,
        assert,
    }) => {
        const owner = await adminMember();
        const staff = await staffMember();
        const grant = await createGrant(owner);
        const { id, revision } = await createWrittenPost(client, owner, "عنوان تأییدشده");
        const when = DateTime.utc().plus({ hours: 2 });
        (await publishPostApi(client, owner, id, { base_revision: revision, publish_at: when.toISO()! })).assertStatus(200);
        const snapshot = await db.from("shop_posts").where("id", id).firstOrFail();
        assert.deepEqual(snapshot.scheduled_titles, { fa: "عنوان تأییدشده", en: null });

        const byStaff = await savePostDraft(client, staff, id, {
            base_revision: revision,
            document: textDocument("متن نوشته"),
            title: { fa: "عنوان کارمند" },
        });
        byStaff.assertStatus(200);
        const byGrant = await grantRequest(client, "put", `/api/v1/admin/mcp/drafts/posts/${id}`, grant).json({
            base_revision: draftOf(byStaff.body()).revision,
            document: textDocument("متن نوشته"),
            title: { fa: "عنوان دستیار", en: "Assistant title" },
        });
        byGrant.assertStatus(200);

        assert.equal(await publishDuePosts(when.plus({ minutes: 1 }).toJSDate()), 1);
        const version = await db.from("shop_post_versions").where("post_id", id).firstOrFail();
        assert.equal(version.title_fa, "عنوان تأییدشده");
        assert.isNull(version.title_en);
        const after = await db.from("shop_posts").where("id", id).firstOrFail();
        assert.isNull(after.scheduled_titles, "the snapshot is cleared with the schedule");
        const detail = postOf((await client.get(`/api/v1/admin/posts/${id}`).loginAs(owner)).body());
        assert.equal(detail.display_status, "published");
        assert.isTrue(detail.has_unpublished_changes, "the later draft title still waits for an admin");
    });

    test("publishing always shows a hidden post; an identical scheduled publish writes no version or publish row", async ({
        client,
        assert,
    }) => {
        const owner = await adminMember();
        const { id, revision } = await createWrittenPost(client, owner, "نوشته پنهان");
        (await publishPostApi(client, owner, id, { base_revision: revision })).assertStatus(200);
        const hide = async () =>
            (await client.post(`/api/v1/admin/posts/${id}/visibility`).loginAs(owner).json({ visible: false })).assertStatus(200);
        const versionCount = async () =>
            Number((await db.from("shop_post_versions").where("post_id", id).count("* as total"))[0]!.total);

        await hide();
        const when = DateTime.utc().plus({ hours: 2 });
        (await publishPostApi(client, owner, id, { base_revision: revision, publish_at: when.toISO()! })).assertStatus(200);
        assert.equal(await publishDuePosts(when.plus({ minutes: 1 }).toJSDate()), 0, "an identical snapshot is not a publish");
        assert.equal(await versionCount(), 1);
        assert.equal(await postAuditCount("posts.publish"), 1);
        const afterJob = await db.from("shop_posts").where("id", id).firstOrFail();
        assert.isTrue(afterJob.visible, "the scheduled publish showed the hidden post");
        assert.isNull(afterJob.scheduled_publish_at);

        await hide();
        const changed = await savePostDraft(client, owner, id, { base_revision: revision, document: textDocument("متن تازه") });
        changed.assertStatus(200);
        const republished = await publishPostApi(client, owner, id, { base_revision: draftOf(changed.body()).revision });
        republished.assertStatus(200);
        assert.equal(publishOf(republished.body()).version!.number, 2);
        assert.isTrue(publishOf(republished.body()).post.visible, "the single publish shows it too");

        await hide();
        const same = await publishPostApi(client, owner, id, { base_revision: draftOf(changed.body()).revision });
        same.assertStatus(200);
        assert.isTrue(publishOf(same.body()).post.visible, "an identical republish still shows the post");
        assert.equal(await versionCount(), 2);
    });

    test("an author without a display name is published with no name, never a part of their email", async ({
        client,
        assert,
    }) => {
        const local = `ali.rezaei.${Date.now()}`;
        const nameless = await createMember({ role: "admin", email: `${local}@example.com` });
        const { id, revision } = await createWrittenPost(client, nameless, "بی‌نام");
        const detail = postOf((await client.get(`/api/v1/admin/posts/${id}`).loginAs(nameless)).body()) as AdminPostBody & {
            author: { id: number; name: string } | null;
        };
        assert.equal(detail.author?.name, local, "the dashboard still tells members apart");

        (await publishPostApi(client, nameless, id, { base_revision: revision })).assertStatus(200);
        const version = await db.from("shop_post_versions").where("post_id", id).firstOrFail();
        assert.isNull(version.author_name);

        const named = await adminMember();
        const other = await createWrittenPost(client, named, "بانام");
        (await publishPostApi(client, named, other.id, { base_revision: other.revision })).assertStatus(200);
        const namedVersion = await db.from("shop_post_versions").where("post_id", other.id).firstOrFail();
        assert.equal(namedVersion.author_name, "مدیر");

        const grant = await createGrant(named);
        const listed = await grantRequest(client, "get", "/api/v1/admin/posts", grant);
        listed.assertStatus(200);
        const rows = (listed.body() as { data: Array<{ id: number; author_user_id: number | null; author_name: string | null }> })
            .data;
        assert.lengthOf(rows, 2);
        for (const row of rows) assert.isNull(row.author_name, "an AI connection reads no member names");
        const created = await grantRequest(client, "post", "/api/v1/admin/posts", grant).json({ title: { fa: "از دستیار" } });
        created.assertStatus(201);
        created.assertAgainstApiSpec();
        const body = (created.body() as { data: { author_name: string | null; author: { name: string } | null } }).data;
        assert.isNull(body.author_name);
        assert.equal(body.author?.name ?? "", "");
        const forMember = (await client.get("/api/v1/admin/posts").loginAs(named)).body() as { data: AdminPostBody[] };
        assert.equal(forMember.data.find((row) => row.id === other.id)!.author_name, "مدیر", "the dashboard keeps names");
    });

    test("versions: list, block diff against the draft, restore publishes a copy and resets the draft", async ({
        client,
        assert,
    }) => {
        const owner = await adminMember();
        const { id } = await createWrittenPost(client, owner, "نسخه‌ها", "یک");
        (await publishPostApi(client, owner, id, { base_revision: 2 })).assertStatus(200);
        (
            await savePostDraft(client, owner, id, { base_revision: 2, document: textDocument("دو"), title: { fa: "نسخه دوم" } })
        ).assertStatus(200);
        (await publishPostApi(client, owner, id, { base_revision: 3 })).assertStatus(200);
        (await savePostDraft(client, owner, id, { base_revision: 3, document: textDocument("سه") })).assertStatus(200);

        const list = await client.get(`/api/v1/admin/posts/${id}/versions`).loginAs(owner);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        const rows = (list.body() as { data: Array<{ id: number; number: number; is_current: boolean }> }).data;
        assert.deepEqual(
            rows.map((row) => [row.number, row.is_current]),
            [
                [2, true],
                [1, false],
            ],
        );
        const first = rows[1]!;

        const shown = await client.get(`/api/v1/admin/posts/${id}/versions/${first.id}`).loginAs(owner);
        shown.assertStatus(200);
        shown.assertAgainstApiSpec();
        const version = (shown.body() as { data: { compare: { against: unknown; diff: Array<{ kind: string }> } } }).data;
        assert.equal(version.compare.against, "draft");
        assert.deepEqual(
            version.compare.diff.map((step) => step.kind),
            ["changed"],
        );
        const vsLive = await client.get(`/api/v1/admin/posts/${id}/versions/${first.id}?compare=live`).loginAs(owner);
        assert.equal((vsLive.body() as { data: { compare: { against: unknown } } }).data.compare.against, "live");
        const vsSelf = await client.get(`/api/v1/admin/posts/${id}/versions/${first.id}?compare=${first.id}`).loginAs(owner);
        const self = (vsSelf.body() as { data: { compare: { against: unknown; diff: Array<{ kind: string }> } } }).data;
        assert.equal(self.compare.against, first.id);
        assert.deepEqual(
            self.compare.diff.map((step) => step.kind),
            ["same"],
        );
        const foreign = await client.get(`/api/v1/admin/posts/${id}/versions/${first.id}?compare=999999`).loginAs(owner);
        foreign.assertStatus(404);
        (await client.get(`/api/v1/admin/posts/${id}/versions/999999`).loginAs(owner)).assertStatus(404);

        const restored = await client
            .post(`/api/v1/admin/posts/${id}/versions/${first.id}/restore`)
            .loginAs(owner)
            .json({ base_revision: 4 });
        restored.assertStatus(200);
        restored.assertAgainstApiSpec();
        const result = publishOf(restored.body());
        assert.equal(result.version!.number, 3);
        assert.equal(result.version!.source, "restore");
        assert.deepEqual(result.post.title, { fa: "نسخه‌ها" });
        assert.isFalse(result.post.has_unpublished_changes);
        assert.equal(await postAuditCount("posts.restore_version"), 1);
    });

    test("discard resets body and title to the live version; a never-published post keeps its draft", async ({
        client,
        assert,
    }) => {
        const owner = await adminMember();
        const { id } = await createWrittenPost(client, owner, "اصلی", "زنده");
        (await publishPostApi(client, owner, id, { base_revision: 2 })).assertStatus(200);
        (
            await savePostDraft(client, owner, id, {
                base_revision: 2,
                document: textDocument("پیش‌نویس"),
                title: { fa: "تغییر" },
            })
        ).assertStatus(200);

        const discarded = await client.post(`/api/v1/admin/posts/${id}/draft/discard`).loginAs(owner).json({ base_revision: 3 });
        discarded.assertStatus(200);
        discarded.assertAgainstApiSpec();
        const post = postOf(discarded.body());
        assert.deepEqual(post.title, { fa: "اصلی" });
        assert.isFalse(post.has_unpublished_changes);
        assert.equal(await postAuditCount("posts.draft_discard"), 1);

        const fresh = await createWrittenPost(client, owner, "تازه");
        const kept = await client.post(`/api/v1/admin/posts/${fresh.id}/draft/discard`).loginAs(owner).json({ base_revision: 2 });
        assert.equal(postOf(kept.body()).revision, 2);
    });

    test("visibility: never published is 409, hide and show are no-ops when repeated", async ({ client, assert }) => {
        const owner = await adminMember();
        const { id, revision } = await createWrittenPost(client, owner, "نمایش");
        const never = await client.post(`/api/v1/admin/posts/${id}/visibility`).loginAs(owner).json({ visible: true });
        never.assertStatus(409);
        assert.equal(errorCode(never.body()), "E_POST_NEVER_PUBLISHED");

        (await publishPostApi(client, owner, id, { base_revision: revision })).assertStatus(200);
        const hidden = await client.post(`/api/v1/admin/posts/${id}/visibility`).loginAs(owner).json({ visible: false });
        hidden.assertStatus(200);
        hidden.assertAgainstApiSpec();
        assert.equal(postOf(hidden.body()).display_status, "hidden");
        await client.post(`/api/v1/admin/posts/${id}/visibility`).loginAs(owner).json({ visible: false });
        assert.equal(await postAuditCount("posts.visibility"), 1);
    });

    test("preview token: off without a secret; valid, expired, tampered and cross-shop tokens", async ({ client, assert }) => {
        const staff = await staffMember();
        const { id } = await createWrittenPost(client, staff, "پیش‌نمایش");
        const off = await client.post(`/api/v1/admin/posts/${id}/preview-token`).loginAs(staff);
        off.assertStatus(409);
        assert.equal(errorCode(off.body()), "E_POST_PREVIEW_UNAVAILABLE");

        storefrontConfig.postPreview.secret = "preview-spec-secret";
        const minted = await client.post(`/api/v1/admin/posts/${id}/preview-token`).loginAs(staff);
        minted.assertStatus(200);
        minted.assertAgainstApiSpec();
        const { url, expires_at: expiresAt } = (minted.body() as { data: { url: string; expires_at: string } }).data;
        assert.match(url, new RegExp(`/blog/_preview/${id}\\?t=v1\\.${id}\\.`));
        const minutes = (new Date(expiresAt).getTime() - Date.now()) / 60_000;
        assert.isAbove(minutes, 29);
        assert.isBelow(minutes, 31);

        const token = decodeURIComponent(new URL(url).searchParams.get("t")!);
        assert.equal(verifyPostPreviewToken(token, TEST_TENANT_ID), id);
        assert.isNull(verifyPostPreviewToken(token, OTHER_TENANT_ID), "bound to the shop");
        assert.isNull(verifyPostPreviewToken(token.replace(`v1.${id}.`, `v1.${id + 1}.`), TEST_TENANT_ID), "tampered id");
        const flipped = token.endsWith("0") ? "1" : "0";
        assert.isNull(verifyPostPreviewToken(`${token.slice(0, -1)}${flipped}`, TEST_TENANT_ID), "tampered signature");
        const old = mintPostPreviewToken(null, TEST_TENANT_ID, id, Math.floor(Date.now() / 1000) - 3600);
        assert.isNull(verifyPostPreviewToken(old.token, TEST_TENANT_ID), "expired");
        assert.isNull(verifyPostPreviewToken("v1.garbage", TEST_TENANT_ID));
    });
});
