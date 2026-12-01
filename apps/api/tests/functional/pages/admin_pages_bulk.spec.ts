import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { defaultDesign } from "@calibra/composer";
import { BAZAAR_MANIFEST } from "@calibra/composer/bazaar";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { storefrontConfig } from "#config/storefront";
import { CacheInvalidation } from "#services/cache_invalidation";
import { drainStorefrontRevalidation, resetStorefrontRevalidation } from "#services/storefront_revalidate/notifier";
import { setRevalidateTransport } from "#services/storefront_revalidate/sender";
import { createCustomer, createOwner, dropOtherTenant, ensureOtherTenant, useTemplate } from "#tests/helpers/composer";
import {
    adminGet,
    adminPost,
    createPageApi,
    insertBarePages,
    insertForeignPage,
    markPublished,
    pageAuditCount,
} from "#tests/helpers/pages";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

/**
 * `POST /api/v1/admin/pages/bulk`: one action on many pages, each through its single-page rules
 * (trash / restore / visibility / delete permanently / duplicate), reported per page instead of
 * all-or-nothing, audited per page, capped, tenant-scoped, and busted once per request.
 */

const URL = "/api/v1/admin/pages/bulk";

interface BulkItem {
    id: number;
    ok: boolean;
    changed: boolean;
    code: string | null;
    message: string | null;
    references: Array<{ surface: string; page_key: string | null; page_id: number | null }>;
    page: { id: number; display_status: string; slug: string; title: { fa: string } } | null;
}

interface BulkBody {
    data: { action: string; results: BulkItem[]; succeeded: number; failed: number };
}

const bulkOf = (body: unknown) => (body as BulkBody).data;
const byId = (body: unknown) => new Map(bulkOf(body).results.map((item) => [item.id, item]));

/** A rich-text page document whose only run links to page `targetId`. */
function linkingDocument(targetId: number) {
    return {
        schema: 1,
        template: "bazaar",
        page: {
            zones: {
                main: [
                    {
                        id: "s_link_000001",
                        type: "bazaar.rich_text",
                        v: 1,
                        settings: {
                            body: {
                                fa: {
                                    v: 1,
                                    blocks: [{ t: "p", runs: [{ text: "x", link: { v: 1, kind: "shop_page", id: targetId } }] }],
                                },
                            },
                        },
                    },
                ],
            },
            settings: {},
        },
    };
}

/** Puts a link to `pageId` in the shop footer's draft (the main design). */
async function linkFromFooter(pageId: number): Promise<void> {
    const design = structuredClone(defaultDesign(BAZAAR_MANIFEST));
    const footer = design.site.zones.footer!.find((section) => section.type === "bazaar.footer_links")!;
    (footer.settings.columns as { links: unknown[] }[])[0]!.links.push({
        id: "l_bulk_0001",
        link: { v: 1, kind: "shop_page", id: pageId },
    });
    const now = DateTime.utc().toSQL()!;
    await db
        .connection("postgres_admin")
        .table("storefront_designs")
        .insert({
            tenant_id: TEST_TENANT_ID,
            template_key: "bazaar",
            draft: JSON.stringify(design),
            draft_revision: 3,
            draft_hash: "2".repeat(64),
            draft_updated_at: now,
            created_at: now,
            updated_at: now,
        });
}

test.group("Admin pages bulk", (group) => {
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

    test("owners only: 401 without a token, 403 for a shopper", async ({ client }) => {
        (await client.post(URL).json({ action: "trash", ids: [1] })).assertStatus(401);
        const shopper = await createCustomer();
        (await adminPost(client, shopper, URL, { action: "trash", ids: [1] })).assertStatus(403);
    });

    test("trash then restore: per-page results, audit rows, no-ops reported as unchanged", async ({ client, assert }) => {
        const owner = await createOwner();
        const a = await createPageApi(client, owner, { preset: "about", title: { fa: "درباره" } });
        const b = await createPageApi(client, owner, { preset: "faq", title: { fa: "پرسش‌ها" } });
        const c = await createPageApi(client, owner, { preset: "terms", title: { fa: "قوانین" } });
        await markPublished(b.id, false);

        const trash = await adminPost(client, owner, URL, { action: "trash", ids: [b.id, a.id] });
        trash.assertStatus(200);
        trash.assertAgainstApiSpec();
        const body = bulkOf(trash.body());
        assert.equal(body.action, "trash");
        assert.deepEqual(
            body.results.map((item) => item.id),
            [b.id, a.id],
            "results keep the request order",
        );
        assert.deepEqual([body.succeeded, body.failed], [2, 0]);
        for (const item of body.results) {
            assert.isTrue(item.ok);
            assert.isTrue(item.changed);
            assert.equal(item.page?.display_status, "trashed");
        }
        assert.equal(await pageAuditCount("pages.trash"), 2);
        const audit = await db.from("admin_audit_log").where("action", "pages.trash").first();
        assert.isTrue(audit.payload.bulk);

        const again = await adminPost(client, owner, URL, { action: "trash", ids: [a.id, c.id] });
        const results = byId(again.body());
        assert.isTrue(results.get(a.id)!.ok);
        assert.isFalse(results.get(a.id)!.changed, "already in the trash: a no-op");
        assert.isTrue(results.get(c.id)!.changed);
        assert.equal(await pageAuditCount("pages.trash"), 3, "no audit for the no-op");

        const counts = await adminGet(client, owner, "/api/v1/admin/pages/counts");
        assert.deepEqual(counts.body().data, { all: 0, published: 0, hidden: 0, draft: 0, trash: 3 });

        const restore = await adminPost(client, owner, URL, { action: "restore", ids: [a.id, b.id, c.id] });
        restore.assertStatus(200);
        restore.assertAgainstApiSpec();
        const restored = byId(restore.body());
        assert.equal(restored.get(b.id)!.page?.display_status, "hidden", "back to its previous state");
        assert.equal(restored.get(a.id)!.page?.display_status, "draft");
        assert.equal(await pageAuditCount("pages.restore"), 3);
        const slugs = await db.from("shop_page_slugs").where("tenant_id", TEST_TENANT_ID).whereIn("page_id", [a.id, b.id, c.id]);
        assert.lengthOf(slugs, 3, "the trash kept every slug reserved, so restoring never collides");
    });

    test("hide and show follow the visibility rules page by page", async ({ client, assert }) => {
        const owner = await createOwner();
        const live = await createPageApi(client, owner, { preset: "about", title: { fa: "درباره" } });
        const hidden = await createPageApi(client, owner, { preset: "faq", title: { fa: "پرسش‌ها" } });
        const draft = await createPageApi(client, owner, { preset: "terms", title: { fa: "قوانین" } });
        const trashed = await createPageApi(client, owner, { preset: "privacy", title: { fa: "حریم" } });
        await markPublished(live.id, true);
        await markPublished(hidden.id, false);
        await markPublished(trashed.id, true);
        await adminPost(client, owner, URL, { action: "trash", ids: [trashed.id] });

        const show = await adminPost(client, owner, URL, { action: "show", ids: [live.id, hidden.id, draft.id, trashed.id] });
        show.assertStatus(200);
        show.assertAgainstApiSpec();
        const results = byId(show.body());
        assert.deepEqual([results.get(live.id)!.ok, results.get(live.id)!.changed], [true, false], "already visible");
        assert.equal(results.get(hidden.id)!.page?.display_status, "published");
        assert.isFalse(results.get(draft.id)!.ok);
        assert.equal(results.get(draft.id)!.code, "E_PAGE_NEVER_PUBLISHED");
        assert.isString(results.get(draft.id)!.message);
        assert.equal(results.get(trashed.id)!.code, "E_PAGE_TRASHED");
        assert.deepEqual([bulkOf(show.body()).succeeded, bulkOf(show.body()).failed], [2, 2]);
        assert.equal(await pageAuditCount("pages.visibility"), 1);

        const hide = await adminPost(client, owner, URL, { action: "hide", ids: [live.id, hidden.id] });
        for (const item of bulkOf(hide.body()).results) assert.equal(item.page?.display_status, "hidden");
        assert.equal(await pageAuditCount("pages.visibility"), 3);
        const rows = await db.from("shop_pages").whereIn("id", [live.id, hidden.id]).select("visible");
        assert.isTrue(rows.every((row) => row.visible === false));
    });

    test("delete permanently: not trashed and referenced pages are skipped, the rest go", async ({ client, assert }) => {
        const owner = await createOwner();
        const free = await createPageApi(client, owner, { preset: "about", title: { fa: "درباره" } });
        const linked = await createPageApi(client, owner, { preset: "terms", title: { fa: "قوانین" } });
        const active = await createPageApi(client, owner, { preset: "faq", title: { fa: "پرسش‌ها" } });
        await linkFromFooter(linked.id);
        await adminPost(client, owner, URL, { action: "trash", ids: [free.id, linked.id] });

        const res = await adminPost(client, owner, URL, { action: "delete", ids: [free.id, linked.id, active.id] });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const results = byId(res.body());
        assert.isTrue(results.get(free.id)!.ok);
        assert.isNull(results.get(free.id)!.page);
        assert.equal(results.get(linked.id)!.code, "E_PAGE_REFERENCED");
        assert.deepEqual(
            results.get(linked.id)!.references.map((ref) => [ref.surface, ref.page_key]),
            [["design_draft", "footer"]],
        );
        assert.equal(results.get(active.id)!.code, "E_PAGE_NOT_TRASHED");
        assert.equal(await pageAuditCount("pages.delete"), 1);

        const left = await db.from("shop_pages").where("tenant_id", TEST_TENANT_ID).select("id");
        assert.sameMembers(
            left.map((row) => Number(row.id)),
            [linked.id, active.id],
        );
        const slug = await adminGet(client, owner, "/api/v1/admin/pages/slug-check?slug=about");
        assert.isTrue(slug.body().data.available, "the deleted page's slug is free again");
    });

    test("delete permanently: a link from a live page blocks, a link from a trashed page does not", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const target = await createPageApi(client, owner, { preset: "terms", title: { fa: "مقصد" } });
        const linking = await createPageApi(client, owner, { preset: "blank", title: { fa: "پیوند" } });
        await db
            .connection("postgres_admin")
            .from("shop_pages")
            .where("id", linking.id)
            .update({ draft: JSON.stringify(linkingDocument(target.id)) });
        await adminPost(client, owner, URL, { action: "trash", ids: [target.id] });

        const alone = await adminPost(client, owner, URL, { action: "delete", ids: [target.id] });
        const refused = byId(alone.body()).get(target.id)!;
        assert.equal(refused.code, "E_PAGE_REFERENCED");
        assert.deepEqual(
            refused.references.map((ref) => [ref.surface, ref.page_id]),
            [["page_draft", linking.id]],
        );
        assert.equal(await pageAuditCount("pages.delete"), 0, "a refused page writes no audit row");

        await adminPost(client, owner, URL, { action: "trash", ids: [linking.id] });
        const both = await adminPost(client, owner, URL, { action: "delete", ids: [target.id, linking.id] });
        both.assertStatus(200);
        assert.deepEqual([bulkOf(both.body()).succeeded, bulkOf(both.body()).failed], [2, 0]);
        assert.equal(await pageAuditCount("pages.delete"), 2);
        const total = await db.from("shop_pages").where("tenant_id", TEST_TENANT_ID).count("* as total");
        assert.equal(Number(total[0]!.total), 0);
    });

    test("duplicate copies each page and stops at the page limit", async ({ client, assert }) => {
        const owner = await createOwner();
        const a = await createPageApi(client, owner, { preset: "faq", title: { fa: "پرسش‌ها", en: "FAQ" } });
        const res = await adminPost(client, owner, URL, { action: "duplicate", ids: [a.id] });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const copy = byId(res.body()).get(a.id)!.page!;
        assert.notEqual(copy.id, a.id);
        assert.equal(copy.slug, "faq-2");
        assert.equal(copy.title.fa, "پرسش‌ها (کپی)");
        assert.equal(copy.display_status, "draft");
        assert.equal(await pageAuditCount("pages.duplicate"), 1);

        await insertBarePages(197);
        const b = await createPageApi(client, owner, { preset: "blank", title: { fa: "دو" } });
        const capped = await adminPost(client, owner, URL, { action: "duplicate", ids: [a.id, b.id] });
        const results = bulkOf(capped.body()).results;
        assert.deepEqual(
            results.map((item) => item.ok),
            [false, false],
        );
        assert.equal(results[0]!.code, "E_PAGES_LIMIT");
        const total = await db.from("shop_pages").where("tenant_id", TEST_TENANT_ID).count("* as total");
        assert.equal(Number(total[0]!.total), 200);
    });

    test("the request is validated: action, 1 to 100 distinct ids", async ({ client, assert }) => {
        const owner = await createOwner();
        const tooMany = Array.from({ length: 101 }, (_, i) => i + 1);
        for (const body of [
            { action: "trash", ids: tooMany },
            { action: "trash", ids: [] },
            { action: "trash", ids: [1, 1] },
            { action: "trash", ids: [0] },
            { action: "publish", ids: [1] },
            { ids: [1] },
        ]) {
            const res = await adminPost(client, owner, URL, body);
            res.assertStatus(422);
            assert.isDefined(res.body().errors, JSON.stringify(body));
        }
        const hundred = await adminPost(client, owner, URL, { action: "trash", ids: tooMany.slice(0, 100) });
        hundred.assertStatus(200);
        assert.equal(bulkOf(hundred.body()).failed, 100);
        assert.equal(bulkOf(hundred.body()).results[0]!.code, "E_PAGE_NOT_FOUND");
    });

    test("another shop's ids read as not found and stay untouched", async ({ client, assert }) => {
        const owner = await createOwner();
        const own = await createPageApi(client, owner, { preset: "about", title: { fa: "درباره" } });
        const foreign = await insertForeignPage("foreign-bulk");
        for (const action of ["trash", "hide", "duplicate"]) {
            const res = await adminPost(client, owner, URL, { action, ids: [foreign, own.id] });
            res.assertStatus(200);
            const results = byId(res.body());
            assert.equal(results.get(foreign)!.code, "E_PAGE_NOT_FOUND", action);
            assert.isNull(results.get(foreign)!.page);
        }
        const row = await db.connection("postgres_admin").from("shop_pages").where("id", foreign).first();
        assert.isNull(row.deleted_at);
        assert.isTrue(row.visible);
        const copies = await db.connection("postgres_admin").from("shop_pages").whereNot("tenant_id", TEST_TENANT_ID);
        assert.lengthOf(copies, 1, "nothing was copied from the other shop");
    });

    test("one storefront bust per request covers every changed page", async ({ client, assert }) => {
        const owner = await createOwner();
        const pages = [];
        for (const preset of ["about", "faq", "terms"]) {
            const page = await createPageApi(client, owner, { preset, title: { fa: preset } });
            await markPublished(page.id, true);
            pages.push(page);
        }
        const sent: Array<{ tags: string[] }> = [];
        const saved = { ...storefrontConfig.revalidate };
        const invalidation = CacheInvalidation as { pagesChanged: typeof CacheInvalidation.pagesChanged };
        const bust = invalidation.pagesChanged;
        const busts: number[][] = [];
        storefrontConfig.revalidate.url = "http://web.internal:3000/internal/revalidate";
        storefrontConfig.revalidate.secret = "bulk-test-secret";
        storefrontConfig.revalidate.coalesceMs = 60_000;
        resetStorefrontRevalidation();
        setRevalidateTransport(async (_url, init) => {
            sent.push(JSON.parse(init.body));
            return { status: 204 };
        });
        invalidation.pagesChanged = async (tenantId, ids, options) => {
            busts.push(ids.map(Number));
            await bust(tenantId, ids, options);
        };
        try {
            const ids = pages.map((page) => page.id);
            (await adminPost(client, owner, URL, { action: "hide", ids })).assertStatus(200);
            await drainStorefrontRevalidation();
            assert.deepEqual(busts, [ids]);
            assert.lengthOf(sent, 1);
            assert.includeMembers(sent[0]!.tags, [
                ...ids.map((id) => `t:${TEST_TENANT_SLUG}:page:${id}`),
                `t:${TEST_TENANT_SLUG}:pages`,
                `t:${TEST_TENANT_SLUG}:sitemap`,
            ]);

            busts.length = 0;
            (await adminPost(client, owner, URL, { action: "hide", ids })).assertStatus(200);
            assert.lengthOf(busts, 0, "no changed page, no bust");
        } finally {
            invalidation.pagesChanged = bust;
            resetStorefrontRevalidation();
            setRevalidateTransport(null);
            Object.assign(storefrontConfig.revalidate, saved);
        }
    });
});
