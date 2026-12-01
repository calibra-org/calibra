import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { DesignDocument, PageDocument, SectionInstance } from "@calibra/composer";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import ShopPageVersion from "#models/shop_page_version";
import { publishDuePages } from "#services/pages/scheduled_publish";
import {
    createOwner,
    dropOtherTenant,
    ensureOtherTenant,
    loadDraft,
    mintToken,
    readyToWrite,
    startSession,
    tab,
    useTemplate,
} from "#tests/helpers/composer";
import {
    adminDelete,
    adminPost,
    createPageApi,
    errorCode,
    fillPlaceholders,
    insertForeignPage,
    issueCodes,
    pageAuditCount,
    pageDraft,
    publishFilled,
    savePage,
} from "#tests/helpers/pages";

/**
 * The editor surface of content pages (spec §3, §4, §6.2): the lock and revision rules, size and
 * validation, section ids clear of the site ids, no-op saves, the publish rules (empty, placeholders
 * per title locale, Persian title), visibility on publish, the combined publish, versions and
 * restore, the `page:<id>` handoff, trashed pages, scheduling, referential safety and the 40-section
 * cap of content pages.
 */

const section = (id: string, type: string, settings: Record<string, unknown> = {}): SectionInstance => ({
    id,
    type: `bazaar.${type}`,
    v: 1,
    settings,
});

const doc = (main: SectionInstance[]): PageDocument => ({
    schema: 1,
    template: "bazaar",
    page: { zones: { main }, settings: {} },
});

async function setup(client: Parameters<typeof startSession>[0]) {
    const owner = await createOwner({ name: "Mina" });
    const editor = tab(client, await startSession(client, owner));
    return { owner, editor };
}

test.group("Composer content pages", (group) => {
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

    test("lists pages (not trashed), and every route needs an editor session", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const about = await createPageApi(client, owner, { preset: "about", title: { fa: "درباره ما" } });
        const trashed = await createPageApi(client, owner, { preset: "blank", title: { fa: "دور" } });
        (await adminDelete(client, owner, `/api/v1/admin/pages/${trashed.id}`)).assertStatus(204);

        (await client.get("/api/v1/composer/pages")).assertStatus(401);
        const list = await editor.get("/api/v1/composer/pages");
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.deepEqual(
            list.body().data.map((page: { id: number }) => page.id),
            [about.id],
        );

        const draft = await editor.get(`/api/v1/composer/pages/${about.id}/design`);
        draft.assertStatus(200);
        draft.assertAgainstApiSpec();
        assert.equal(draft.body().data.page.preset, "about");
        assert.equal(draft.body().data.revision, 1);
    });

    test("writes need the lock and the current revision; size and validity are enforced", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        const draft = await pageDraft(editor, page.id);

        (await savePage(editor, page.id, draft.document, draft.revision)).assertStatus(423);
        await readyToWrite(editor);

        const stale = await savePage(editor, page.id, draft.document, draft.revision + 5);
        stale.assertStatus(409);
        assert.equal(errorCode(stale.body()), "E_COMPOSER_STALE");

        const huge = doc(
            Array.from({ length: 12 }, (_, i) =>
                section(`s_big_${String(i).padStart(4, "0")}`, "rich_text", {
                    body: { fa: { v: 1, blocks: [{ t: "p", runs: [{ text: "x".repeat(18_000) }] }] } },
                }),
            ),
        );
        const tooLarge = await savePage(editor, page.id, huge, draft.revision);
        tooLarge.assertStatus(413);
        assert.equal(errorCode(tooLarge.body()), "E_COMPOSER_TOO_LARGE");

        const hero = await savePage(editor, page.id, doc([section("s_hero_0001", "hero")]), draft.revision);
        hero.assertStatus(422);
        assert.equal(errorCode(hero.body()), "E_COMPOSER_INVALID");
        assert.include(issueCodes(hero.body()), "section_not_allowed_on_page");

        const html = await savePage(
            editor,
            page.id,
            doc([
                section("s_rich_0001", "rich_text", {
                    body: { fa: { v: 1, blocks: [{ t: "p", runs: [{ text: "<script>" }] }] } },
                }),
            ]),
            draft.revision,
        );
        html.assertStatus(422);
        assert.include(issueCodes(html.body()), "text_html");
    });

    test("rich-text runs keep the spaces at their edges through the save", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        const draft = await pageDraft(editor, page.id);
        await readyToWrite(editor);
        const runs = [{ text: "ما سفارش‌ها را " }, { text: "در سریع‌ترین زمان", marks: ["b"] }, { text: " ارسال می‌کنیم" }];
        const saved = await savePage(
            editor,
            page.id,
            doc([section("s_rich_0001", "rich_text", { body: { fa: { v: 1, blocks: [{ t: "p", runs }, { t: "hr" }] } } })]),
            draft.revision,
        );
        saved.assertStatus(200);
        const stored = (await pageDraft(editor, page.id)).document.page.zones.main![0]!.settings.body as {
            fa: { blocks: { runs?: { text: string }[] }[] };
        };
        assert.deepEqual(
            stored.fa.blocks[0]!.runs!.map((run) => run.text),
            runs.map((run) => run.text),
        );
        assert.equal(stored.fa.blocks.length, 2);
    });

    test("section ids must be clear of the site ids; the same document again is a no-op", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        const draft = await pageDraft(editor, page.id);
        await readyToWrite(editor);

        const clash = await savePage(editor, page.id, doc([section("d_footer_links", "spacer")]), draft.revision);
        clash.assertStatus(422);
        assert.include(issueCodes(clash.body()), "duplicate_id");

        const next = doc([...draft.document.page.zones.main!, section("s_spacer_01", "spacer", { size: "lg" })]);
        const saved = await savePage(editor, page.id, next, draft.revision);
        saved.assertStatus(200);
        saved.assertAgainstApiSpec();
        assert.equal(saved.body().data.revision, 2);
        assert.equal(await pageAuditCount("composer.page.save"), 1);
        const again = await savePage(editor, page.id, saved.body().data.document, 2);
        again.assertStatus(200);
        assert.equal(again.body().data.revision, 2);
        assert.equal(await pageAuditCount("composer.page.save"), 1);
    });

    test("publish refuses an empty page, placeholders and a missing Persian title", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const page = await createPageApi(client, owner, { preset: "about", title: { fa: "درباره ما" } });
        await readyToWrite(editor);
        const draft = await pageDraft(editor, page.id);

        const placeholders = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, { base_revision: draft.revision });
        placeholders.assertStatus(422);
        assert.equal(errorCode(placeholders.body()), "E_PAGE_NOT_PUBLISHABLE");
        assert.include(issueCodes(placeholders.body()), "placeholder_left");

        const empty = await savePage(editor, page.id, doc([]), draft.revision);
        empty.assertStatus(200);
        const refused = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, { base_revision: 2 });
        assert.deepEqual(issueCodes(refused.body()), ["page_empty"]);

        await savePage(editor, page.id, fillPlaceholders(draft.document), 2);
        await db.from("shop_page_translations").where("page_id", page.id).where("locale", "fa").update({ title: " " });
        const noTitle = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, { base_revision: 3 });
        noTitle.assertStatus(422);
        assert.equal(errorCode(noTitle.body()), "E_PAGE_TITLE_REQUIRED");
    });

    test("a Persian-only page from a preset publishes once its Persian placeholders are filled; English copy never blocks it", async ({
        client,
        assert,
    }) => {
        const { owner, editor } = await setup(client);
        const page = await createPageApi(client, owner, { preset: "terms", title: { fa: "قوانین" } });
        await readyToWrite(editor);
        const draft = await pageDraft(editor, page.id);
        const filled = fillPlaceholders(draft.document);
        const body = filled.page.zones.main![1]!.settings.body as Record<string, unknown>;
        body.en = { v: 1, blocks: [{ t: "p", runs: [{ text: "⟦english blank⟧" }] }] };
        (await savePage(editor, page.id, filled, draft.revision)).assertStatus(200);
        const res = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, { base_revision: 2 });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.page.display_status, "published");
        assert.isTrue(res.body().data.page.visible, "the first publish shows the page");
        assert.equal(res.body().data.version.number, 1);
        assert.equal(await pageAuditCount("composer.page.publish"), 1);

        const withEn = await createPageApi(client, owner, { preset: "terms", title: { fa: "قوانین ۲", en: "Terms" } });
        const enDraft = await pageDraft(editor, withEn.id);
        const fillFa = fillPlaceholders(enDraft.document);
        (fillFa.page.zones.main![1]!.settings.body as Record<string, unknown>).en = {
            v: 1,
            blocks: [{ t: "p", runs: [{ text: "⟦english blank⟧" }] }],
        };
        (await savePage(editor, withEn.id, fillFa, enDraft.revision)).assertStatus(200);
        const blocked = await editor.post(`/api/v1/composer/pages/${withEn.id}/publish`, { base_revision: 2 });
        blocked.assertStatus(422);
        const issue = (blocked.body().errors[0].issues as { code: string; params?: { locale?: string } }[])[0]!;
        assert.equal(issue.code, "placeholder_left");
        assert.equal(issue.params?.locale, "en");
    });

    test("publishing a hidden page keeps it hidden unless `show: true`; a same-hash republish is a no-op", async ({
        client,
        assert,
    }) => {
        const { owner, editor } = await setup(client);
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        await readyToWrite(editor);
        (await publishFilled(editor, page.id)).assertStatus(200);
        (await adminPost(client, owner, `/api/v1/admin/pages/${page.id}/visibility`, { visible: false })).assertStatus(200);

        const draft = await pageDraft(editor, page.id);
        const changed = doc([...draft.document.page.zones.main!, section("s_spacer_01", "spacer")]);
        const saved = await savePage(editor, page.id, changed, draft.revision);
        const hidden = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
            base_revision: saved.body().data.revision,
        });
        hidden.assertStatus(200);
        assert.equal(hidden.body().data.page.display_status, "hidden");
        assert.equal(hidden.body().data.version.number, 2);

        const same = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
            base_revision: saved.body().data.revision,
        });
        assert.equal(same.body().data.version.number, 2, "nothing new to publish");

        const shown = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
            base_revision: saved.body().data.revision,
            show: true,
        });
        shown.assertStatus(200);
        assert.equal(shown.body().data.page.display_status, "published");
        assert.equal(shown.body().data.version.number, 2);
    });

    test("a combined publish ships the design and the page together, or neither", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        const { revision: designRevision } = await readyToWrite(editor);
        const draft = await pageDraft(editor, page.id);

        const failed = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
            base_revision: draft.revision,
            design_base_revision: designRevision + 7,
        });
        failed.assertStatus(409);
        const versions = await db.from("shop_page_versions").where("page_id", page.id).count("* as total");
        assert.equal(Number(versions[0]!.total), 0, "the page did not go live without the design");

        const both = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
            base_revision: draft.revision,
            design_base_revision: designRevision,
        });
        both.assertStatus(200);
        assert.isNumber(both.body().data.design_version_id);
        assert.equal(both.body().data.version.number, 1);

        const empty = await savePage(editor, page.id, doc([]), draft.revision);
        const designNow = await loadDraft(editor);
        const pageFails = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
            base_revision: empty.body().data.revision,
            design_base_revision: designNow.revision,
        });
        pageFails.assertStatus(422);
        const designVersions = await db.from("storefront_design_versions").count("* as total");
        assert.equal(Number(designVersions[0]!.total), 1, "the design publish rolled back with the page");
    });

    test("versions, a version's document and restore", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        await readyToWrite(editor);
        (await publishFilled(editor, page.id)).assertStatus(200);
        const first = await pageDraft(editor, page.id);
        const two = doc([...first.document.page.zones.main!, section("s_spacer_01", "spacer")]);
        const saved = await savePage(editor, page.id, two, first.revision);
        (
            await editor.post(`/api/v1/composer/pages/${page.id}/publish`, { base_revision: saved.body().data.revision })
        ).assertStatus(200);

        const list = await editor.get(`/api/v1/composer/pages/${page.id}/versions`);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.deepEqual(
            list.body().data.map((v: { number: number; is_current: boolean }) => [v.number, v.is_current]),
            [
                [2, true],
                [1, false],
            ],
        );
        const v1 = list.body().data[1].id;
        const detail = await editor.get(`/api/v1/composer/pages/${page.id}/versions/${v1}`);
        detail.assertStatus(200);
        detail.assertAgainstApiSpec();
        assert.lengthOf(detail.body().data.document.page.zones.main, 1);

        const current = await pageDraft(editor, page.id);
        const restored = await editor.post(`/api/v1/composer/pages/${page.id}/versions/${v1}/restore`, {
            base_revision: current.revision,
        });
        restored.assertStatus(200);
        restored.assertAgainstApiSpec();
        assert.lengthOf(restored.body().data.document.page.zones.main, 1);
        const after = await editor.get(`/api/v1/composer/pages/${page.id}/versions`);
        assert.equal(after.body().data[0].source, "restore");

        const discardFrom = await pageDraft(editor, page.id);
        await savePage(editor, page.id, doc([]), discardFrom.revision);
        const discarded = await editor.post(`/api/v1/composer/pages/${page.id}/design/discard`, {
            base_revision: discardFrom.revision + 1,
        });
        discarded.assertStatus(200);
        assert.lengthOf(discarded.body().data.document.page.zones.main, 1);
    });

    test("the handoff opens a content page of this shop only, never a trashed one", async ({ client, assert }) => {
        const owner = await createOwner();
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        const token = await mintToken(client, owner, `page:${page.id}`);
        assert.match(token, /^cht_/);
        const foreign = await insertForeignPage();
        const refused = await adminPost(client, owner, "/api/v1/admin/composer/handoff", { page: `page:${foreign}` });
        refused.assertStatus(404);
        for (const bad of ["page:0", "page:01", "page:abc", "content"]) {
            (await adminPost(client, owner, "/api/v1/admin/composer/handoff", { page: bad })).assertStatus(422);
        }
        (await adminDelete(client, owner, `/api/v1/admin/pages/${page.id}`)).assertStatus(204);
        const trashed = await adminPost(client, owner, "/api/v1/admin/composer/handoff", { page: `page:${page.id}` });
        trashed.assertStatus(409);
        assert.equal(errorCode(trashed.body()), "E_PAGE_TRASHED");
    });

    test("a trashed page answers 409 E_PAGE_TRASHED to every editor write; a missing one 404", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        await readyToWrite(editor);
        const draft = await pageDraft(editor, page.id);
        (await adminDelete(client, owner, `/api/v1/admin/pages/${page.id}`)).assertStatus(204);
        const write = await savePage(editor, page.id, draft.document, draft.revision);
        write.assertStatus(409);
        assert.equal(errorCode(write.body()), "E_PAGE_TRASHED");
        const publish = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, { base_revision: draft.revision });
        assert.equal(errorCode(publish.body()), "E_PAGE_TRASHED");
        const missing = await savePage(editor, 99_999_999, draft.document, 1);
        missing.assertStatus(404);
        assert.equal(errorCode(missing.body()), "E_PAGE_NOT_FOUND");
        const foreign = await insertForeignPage();
        (await editor.get(`/api/v1/composer/pages/${foreign}/design`)).assertStatus(404);
    });

    test("schedule: the page shows as scheduled, publishes when due, and can be cancelled", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        await readyToWrite(editor);
        const draft = await pageDraft(editor, page.id);
        const past = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
            base_revision: draft.revision,
            publish_at: "2020-01-01T00:00:00Z",
        });
        past.assertStatus(422);
        const when = DateTime.utc().plus({ hours: 2 });
        const scheduled = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
            base_revision: draft.revision,
            publish_at: when.toISO(),
        });
        scheduled.assertStatus(200);
        scheduled.assertAgainstApiSpec();
        assert.equal(scheduled.body().data.page.display_status, "scheduled");
        assert.isNull(scheduled.body().data.version);

        assert.equal(await publishDuePages(new Date()), 0, "not due yet");
        assert.equal(await publishDuePages(when.plus({ minutes: 1 }).toJSDate()), 1);
        const live = await pageDraft(editor, page.id);
        assert.equal(live.page.display_status, "published");
        const version = await db.from("shop_page_versions").where("page_id", page.id).first();
        assert.equal(version.source, "schedule");

        await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
            base_revision: live.revision,
            publish_at: DateTime.utc().plus({ days: 1 }).toISO(),
        });
        (await editor.delete(`/api/v1/composer/pages/${page.id}/schedule`)).assertStatus(204);
        const cancelled = await pageDraft(editor, page.id);
        assert.equal(cancelled.page.display_status, "published");
    });

    test("schedule: at most a year ahead, never with the design; `show` is kept and applied; audited", async ({
        client,
        assert,
    }) => {
        const { owner, editor } = await setup(client);
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        await readyToWrite(editor);
        (await publishFilled(editor, page.id)).assertStatus(200);
        (await adminPost(client, owner, `/api/v1/admin/pages/${page.id}/visibility`, { visible: false })).assertStatus(200);
        const draft = await pageDraft(editor, page.id);
        const design = await loadDraft(editor);

        for (const publishAt of [
            "9999-12-31T23:59:59Z",
            "+275760-09-13T00:00:00Z",
            DateTime.utc().plus({ days: 400 }).toISO()!,
        ]) {
            const far = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
                base_revision: draft.revision,
                publish_at: publishAt,
            });
            far.assertStatus(422);
            assert.equal(errorCode(far.body()), "E_PAGE_SCHEDULE_INVALID", publishAt);
        }
        const when = DateTime.utc().plus({ hours: 1 });
        const withDesign = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
            base_revision: draft.revision,
            design_base_revision: design.revision,
            publish_at: when.toISO(),
            show: true,
        });
        withDesign.assertStatus(422);
        assert.equal(errorCode(withDesign.body()), "E_PAGE_SCHEDULE_WITH_DESIGN");
        assert.equal((await pageDraft(editor, page.id)).page.display_status, "hidden", "nothing was scheduled");

        const scheduled = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
            base_revision: draft.revision,
            publish_at: when.toISO(),
            show: true,
        });
        scheduled.assertStatus(200);
        const publishes = await pageAuditCount("composer.page.publish");
        assert.equal(await publishDuePages(when.plus({ minutes: 1 }).toJSDate()), 1);
        const live = await pageDraft(editor, page.id);
        assert.equal(live.page.display_status, "published", "the scheduled publish showed the hidden page");
        assert.isTrue(live.page.visible);
        assert.equal(await pageAuditCount("composer.page.publish"), publishes + 1, "the scheduled run is audited");
        const audit = await db.from("admin_audit_log").where("action", "composer.page.publish").orderBy("id", "desc").first();
        assert.equal(audit.payload.source, "schedule");

        const again = await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
            base_revision: live.revision,
            publish_at: DateTime.utc().plus({ days: 1 }).toISO(),
        });
        again.assertStatus(200);
        (await editor.delete(`/api/v1/composer/pages/${page.id}/schedule`)).assertStatus(204);
        assert.equal(await pageAuditCount("composer.page.unschedule"), 1);
    });

    test("schedule: one failing page never blocks the others, and loses its schedule once long overdue", async ({
        client,
        assert,
    }) => {
        const { owner, editor } = await setup(client);
        await readyToWrite(editor);
        const broken = await createPageApi(client, owner, { preset: "blank", title: { fa: "خراب" } });
        const fine = await createPageApi(client, owner, { preset: "blank", title: { fa: "سالم" } });
        const when = DateTime.utc().plus({ minutes: 30 });
        for (const [page, at] of [
            [broken, when],
            [fine, when.plus({ minutes: 1 })],
        ] as const) {
            const draft = await pageDraft(editor, page.id);
            (
                await editor.post(`/api/v1/composer/pages/${page.id}/publish`, {
                    base_revision: draft.revision,
                    publish_at: at.toISO(),
                })
            ).assertStatus(200);
        }
        const unpatched = ShopPageVersion.create;
        const original = unpatched.bind(ShopPageVersion);
        ShopPageVersion.create = (async (values: Parameters<typeof original>[0], options?: Parameters<typeof original>[1]) => {
            if (Number((values as { pageId?: unknown } | undefined)?.pageId) === broken.id) throw new Error("boom");
            return original(values, options);
        }) as typeof ShopPageVersion.create;
        try {
            assert.equal(
                await publishDuePages(when.plus({ minutes: 5 }).toJSDate()),
                1,
                "the page after the failing one went live",
            );
            assert.equal((await pageDraft(editor, fine.id)).page.display_status, "published");
            assert.equal((await pageDraft(editor, broken.id)).page.display_status, "scheduled", "retried next run");
            assert.equal(await publishDuePages(when.plus({ hours: 2 }).toJSDate()), 0);
            assert.equal(
                (await pageDraft(editor, broken.id)).page.display_status,
                "draft",
                "a schedule still failing an hour past its time is cleared",
            );
        } finally {
            ShopPageVersion.create = unpatched;
        }
    });

    test("referential safety: a trashed or deleted linked page never breaks a save; a NEW missing link does", async ({
        client,
        assert,
    }) => {
        const { owner, editor } = await setup(client);
        const target = await createPageApi(client, owner, { preset: "blank", title: { fa: "مقصد" } });
        const linking = await createPageApi(client, owner, { preset: "blank", title: { fa: "پیوند دهنده" } });
        const { document: design, revision } = await readyToWrite(editor);

        const withFooter = structuredClone(design) as DesignDocument;
        const footer = withFooter.site.zones.footer!.find((s) => s.type === "bazaar.footer_links")!;
        (footer.settings.columns as { links: unknown[] }[])[0]!.links.push({
            id: "l_target_01",
            link: { v: 1, kind: "shop_page", id: target.id },
        });
        const designSaved = await editor.put("/api/v1/composer/design", { document: withFooter, base_revision: revision });
        designSaved.assertStatus(200);
        assert.include(
            designSaved.body().data.warnings.map((w: { code: string }) => w.code),
            "link_unpublished",
            "a never-published page is an unpublished link",
        );

        const linkDraft = await pageDraft(editor, linking.id);
        const linkDoc = doc([
            section("s_text_0001", "cat_text", {
                title: { fa: "ببینید" },
                link: { v: 1, kind: "shop_page", id: target.id },
                cta: { fa: "برو" },
            }),
        ]);
        const pageSaved = await savePage(editor, linking.id, linkDoc, linkDraft.revision);
        pageSaved.assertStatus(200);

        (await adminDelete(client, owner, `/api/v1/admin/pages/${target.id}`)).assertStatus(204);
        const designAgain = await editor.put("/api/v1/composer/design", {
            document: {
                ...designSaved.body().data.document,
                theme: { ...designSaved.body().data.document.theme, corners: "sharp" },
            },
            base_revision: designSaved.body().data.revision,
        });
        designAgain.assertStatus(200);
        assert.include(
            designAgain.body().data.warnings.map((w: { code: string }) => w.code),
            "link_unpublished",
        );
        const pageAgain = await savePage(
            editor,
            linking.id,
            doc([...linkDoc.page.zones.main!, section("s_spacer_01", "spacer")]),
            pageSaved.body().data.revision,
        );
        pageAgain.assertStatus(200);
        assert.include(
            pageAgain.body().data.warnings.map((w: { code: string }) => w.code),
            "link_unpublished",
        );

        await db.connection("postgres_admin").from("shop_pages").where("id", target.id).delete();
        const missing = await savePage(
            editor,
            linking.id,
            doc([...linkDoc.page.zones.main!, section("s_spacer_02", "spacer")]),
            pageAgain.body().data.revision,
        );
        missing.assertStatus(200);
        assert.include(
            missing.body().data.warnings.map((w: { code: string }) => w.code),
            "link_missing",
        );

        const fresh = await savePage(
            editor,
            linking.id,
            doc([
                ...missing.body().data.document.page.zones.main,
                section("s_text_0002", "cat_text", { link: { v: 1, kind: "shop_page", id: 987_654 } }),
            ]),
            missing.body().data.revision,
        );
        fresh.assertStatus(422);
        assert.include(issueCodes(fresh.body()), "link_not_found");
    });

    test("a content page takes 26–40 sections through the PUT and refuses the 41st", async ({ client, assert }) => {
        const { owner, editor } = await setup(client);
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        await readyToWrite(editor);
        const draft = await pageDraft(editor, page.id);
        const forty = [
            ...Array.from({ length: 10 }, (_, i) => section(`s_spc_${String(i).padStart(4, "0")}`, "spacer")),
            ...Array.from({ length: 20 }, (_, i) => section(`s_txt_${String(i).padStart(4, "0")}`, "rich_text")),
            ...Array.from({ length: 10 }, (_, i) => section(`s_faq_${String(i).padStart(4, "0")}`, "faq")),
        ];
        const ok = await savePage(editor, page.id, doc(forty), draft.revision);
        ok.assertStatus(200);
        assert.lengthOf(ok.body().data.document.page.zones.main, 40);
        const over = await savePage(editor, page.id, doc([...forty, section("s_story_001", "story")]), ok.body().data.revision);
        over.assertStatus(422);
        assert.include(issueCodes(over.body()), "page_max_sections");
    });

    test("create from the editor needs the lock", async ({ client, assert }) => {
        const { editor } = await setup(client);
        const locked = await editor.post("/api/v1/composer/pages", { preset: "faq", title: { fa: "پرسش‌ها" } });
        locked.assertStatus(423);
        await readyToWrite(editor);
        const created = await editor.post("/api/v1/composer/pages", { preset: "faq", title: { fa: "پرسش‌ها" } });
        created.assertStatus(201);
        created.assertAgainstApiSpec();
        assert.equal(created.body().data.slug, "faq");
        assert.equal(await pageAuditCount("composer.page.create"), 1);
    });
});
