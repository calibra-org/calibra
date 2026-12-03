import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { defaultDesign } from "@raayti/composer";
import { BAZAAR_MANIFEST } from "@raayti/composer/bazaar";
import { DateTime } from "luxon";

import { invalidateTenantResolution } from "#services/platform/tenant_cache";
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
import {
    type AdminPageBody,
    adminDelete,
    adminGet,
    adminPatch,
    adminPost,
    createPageApi,
    errorCode,
    insertBarePages,
    insertForeignPage,
    markPublished,
    pageAuditCount,
} from "#tests/helpers/pages";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Admin Pages (spec `apps/web/docs/pages.md` §2, §6): CRUD from presets, the slug rules (Persian,
 * Arabic letters, ZWNJ, digits, presentation forms, reserved / numeric slugs), history and races,
 * the page limit, visibility and display status, trash / restore / duplicate, the referential guard
 * on permanent delete, the recommended bundle, a template that cannot design pages, tenant
 * isolation and hostile input.
 */

const data = (body: unknown) => (body as { data: AdminPageBody }).data;

test.group("Admin pages", (group) => {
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
        (await client.get("/api/v1/admin/pages")).assertStatus(401);
        const shopper = await createCustomer();
        (await adminGet(client, shopper, "/api/v1/admin/pages")).assertStatus(403);
    });

    test("creates a page from a preset: hidden, never published, Persian copy only", async ({ client, assert }) => {
        const owner = await createOwner();
        const res = await adminPost(client, owner, "/api/v1/admin/pages", { preset: "about", title: { fa: "درباره ما" } });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const page = data(res.body());
        assert.equal(page.slug, "about");
        assert.equal(page.url_path, "/pages/about");
        assert.equal(page.display_status, "draft");
        assert.isFalse(page.visible);
        assert.deepEqual(page.title, { fa: "درباره ما" });
        const row = await db.from("shop_pages").where("id", page.id).first();
        assert.notInclude(JSON.stringify(row.draft), '"en"');
        assert.equal(await pageAuditCount("pages.create"), 1);

        const en = await createPageApi(client, owner, { preset: "contact", title: { fa: "تماس", en: "Contact us" } });
        const enRow = await db.from("shop_pages").where("id", en.id).first();
        assert.include(JSON.stringify(enRow.draft), '"en"');
        assert.deepEqual(en.title, { fa: "تماس", en: "Contact us" });
    });

    test("list, counts, presets and show follow the spec", async ({ client, assert }) => {
        const owner = await createOwner();
        const about = await createPageApi(client, owner, { preset: "about", title: { fa: "درباره ما" } });
        const terms = await createPageApi(client, owner, { preset: "terms", title: { fa: "قوانین" } });
        await markPublished(terms.id);

        const list = await adminGet(client, owner, "/api/v1/admin/pages");
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.lengthOf(list.body().data, 2);

        const search = await adminGet(client, owner, `/api/v1/admin/pages?q=${encodeURIComponent("قوانین")}`);
        assert.deepEqual(
            search.body().data.map((page: AdminPageBody) => page.id),
            [terms.id],
        );
        const published = await adminGet(client, owner, "/api/v1/admin/pages?status=published");
        assert.deepEqual(
            published.body().data.map((page: AdminPageBody) => page.id),
            [terms.id],
        );
        const drafts = await adminGet(client, owner, "/api/v1/admin/pages?status=draft&sort[]=slug:asc");
        assert.deepEqual(
            drafts.body().data.map((page: AdminPageBody) => page.id),
            [about.id],
        );

        const counts = await adminGet(client, owner, "/api/v1/admin/pages/counts");
        counts.assertStatus(200);
        counts.assertAgainstApiSpec();
        assert.deepEqual(counts.body().data, { all: 2, published: 1, hidden: 0, draft: 1, trash: 0 });

        const presets = await adminGet(client, owner, "/api/v1/admin/pages/presets");
        presets.assertStatus(200);
        presets.assertAgainstApiSpec();
        const byKey = new Map(presets.body().data.map((preset: { key: string; exists: boolean }) => [preset.key, preset.exists]));
        assert.isTrue(byKey.get("about"));
        assert.isFalse(byKey.get("privacy"));
        assert.lengthOf(presets.body().data, 9);

        const show = await adminGet(client, owner, `/api/v1/admin/pages/${about.id}`);
        show.assertStatus(200);
        show.assertAgainstApiSpec();
        assert.deepEqual(show.body().data.limits, { max_pages: 200, used: 2 });
        assert.isTrue(show.body().data.composable);
    });

    test("slugs are normalized: Arabic letters, ZWNJ, digits, presentation forms, the Arabic letter mark", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const cases: [string, string][] = [
            ["شرايط و قوانين", "شرایط-و-قوانین"],
            ["می‌خواهم", "می-خواهم"],
            ["قوانين ۱۴۰۳", "قوانین-1403"],
            ["ﻻﺎ", "لاا"],
            ["a؜b", "a-b"],
            ["About Us!", "about-us"],
        ];
        for (const [raw, slug] of cases) {
            const check = await adminGet(client, owner, `/api/v1/admin/pages/slug-check?slug=${encodeURIComponent(raw)}`);
            check.assertStatus(200);
            check.assertAgainstApiSpec();
            assert.deepEqual(check.body().data, { slug, available: true, reason: null }, raw);
            const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" }, slug: raw });
            assert.equal(page.slug, slug, raw);
            assert.equal(page.url_path, `/pages/${encodeURIComponent(slug)}`);
        }
    });

    test("refuses invalid, reserved and all-digit slugs", async ({ client, assert }) => {
        const owner = await createOwner();
        for (const [slug, reason] of [
            ["123", "invalid"],
            ["۱۲۳", "invalid"],
            ["!!!", "invalid"],
            ["new", "reserved"],
            ["index", "reserved"],
        ]) {
            const check = await adminGet(client, owner, `/api/v1/admin/pages/slug-check?slug=${encodeURIComponent(slug)}`);
            assert.equal(check.body().data.reason, reason, slug);
            const res = await adminPost(client, owner, "/api/v1/admin/pages", { preset: "blank", title: { fa: "x" }, slug });
            res.assertStatus(422);
            assert.equal(errorCode(res.body()), "E_PAGE_SLUG_INVALID", slug);
        }
        assert.equal(await pageAuditCount("pages.create"), 0);
    });

    test("taken slugs: an explicit one is refused, an automatic one gets -2", async ({ client, assert }) => {
        const owner = await createOwner();
        await createPageApi(client, owner, { preset: "about", title: { fa: "درباره" } });
        const again = await adminPost(client, owner, "/api/v1/admin/pages", {
            preset: "blank",
            title: { fa: "x" },
            slug: "about",
        });
        again.assertStatus(422);
        assert.equal(errorCode(again.body()), "E_PAGE_SLUG_TAKEN");
        const auto = await createPageApi(client, owner, { preset: "about", title: { fa: "درباره ۲" } });
        assert.equal(auto.slug, "about-2");
        const fromTitle = await createPageApi(client, owner, { preset: "blank", title: { fa: "تخفیف ویژه", en: "Big Sale" } });
        assert.equal(fromTitle.slug, "big-sale");
        const persian = await createPageApi(client, owner, { preset: "blank", title: { fa: "تخفیف ویژه" } });
        assert.equal(persian.slug, "تخفیف-ویژه");
    });

    test("two concurrent creates with the same slug: one 201, one 422 E_PAGE_SLUG_TAKEN, never a 500", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const body = { preset: "blank", title: { fa: "هم‌زمان" }, slug: "same-slug" };
        const responses = await Promise.all([
            adminPost(client, owner, "/api/v1/admin/pages", body),
            adminPost(client, owner, "/api/v1/admin/pages", body),
        ]);
        const statuses = responses.map((res) => res.status()).sort();
        assert.deepEqual(statuses, [201, 422]);
        const loser = responses.find((res) => res.status() === 422)!;
        assert.equal(errorCode(loser.body()), "E_PAGE_SLUG_TAKEN");
    });

    test("rename keeps old slugs (history), refuses them to other pages, renames back, caps at 10", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const page = await createPageApi(client, owner, { preset: "about", title: { fa: "درباره" } });
        const other = await createPageApi(client, owner, { preset: "blank", title: { fa: "دیگر" } });

        const renamed = await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { slug: "company" });
        renamed.assertStatus(200);
        renamed.assertAgainstApiSpec();
        assert.equal(data(renamed.body()).slug, "company");
        assert.deepEqual(data(renamed.body()).old_slugs, ["about"]);
        assert.equal(await pageAuditCount("pages.rename"), 1);

        const history = await adminGet(client, owner, `/api/v1/admin/pages/slug-check?slug=about&page_id=${other.id}`);
        assert.deepEqual(history.body().data, { slug: "about", available: false, reason: "history" });
        const steal = await adminPatch(client, owner, `/api/v1/admin/pages/${other.id}`, { slug: "about" });
        assert.equal(errorCode(steal.body()), "E_PAGE_SLUG_TAKEN");
        const current = await adminGet(client, owner, `/api/v1/admin/pages/slug-check?slug=company&page_id=${other.id}`);
        assert.equal(current.body().data.reason, "taken");

        const back = await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { slug: "about" });
        back.assertStatus(200);
        assert.equal(data(back.body()).slug, "about");
        assert.deepEqual(data(back.body()).old_slugs, ["company"]);

        for (let i = 1; i <= 11; i += 1) {
            (await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { slug: `step-${i}` })).assertStatus(200);
        }
        const final = data((await adminGet(client, owner, `/api/v1/admin/pages/${page.id}`)).body());
        assert.lengthOf(final.old_slugs, 10);
        assert.notInclude(final.old_slugs, "company");
        assert.notInclude(final.old_slugs, "about");
        const freed = await adminGet(client, owner, `/api/v1/admin/pages/slug-check?slug=company&page_id=${other.id}`);
        assert.isTrue(freed.body().data.available);
    });

    test("PATCH: titles and SEO, and a repeat is a no-op without an audit row", async ({ client, assert }) => {
        const owner = await createOwner();
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        const body = {
            title: { fa: "صفحهٔ تازه", en: "Fresh page" },
            seo: { fa: { title: "عنوان سئو", description: "توضیح" }, en: { description: "Description" } },
            noindex: true,
        };
        const res = await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, body);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(data(res.body()).title, { fa: "صفحهٔ تازه", en: "Fresh page" });
        assert.deepEqual(data(res.body()).seo, {
            fa: { title: "عنوان سئو", description: "توضیح" },
            en: { title: null, description: "Description" },
        });
        assert.equal(await pageAuditCount("pages.update"), 1);

        const audit = await db.from("admin_audit_log").where("action", "pages.update").first();
        assert.deepEqual(audit.payload.before.title, { fa: "صفحه" }, "the audit row keeps the old value");
        assert.deepEqual(audit.payload.after.title, { fa: "صفحهٔ تازه", en: "Fresh page" });
        assert.isFalse(audit.payload.before.noindex);
        assert.isTrue(audit.payload.after.noindex);
        assert.notProperty(audit.payload.before, "og_image", "only changed fields");

        (await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, body)).assertStatus(200);
        assert.equal(await pageAuditCount("pages.update"), 1, "the same values write nothing");

        const dropEn = await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { title: { en: null } });
        assert.deepEqual(data(dropEn.body()).title, { fa: "صفحهٔ تازه" });
        assert.deepEqual(data(dropEn.body()).seo.en, { title: null, description: null });
    });

    test("hostile titles, SEO and slugs are refused", async ({ client, assert }) => {
        const owner = await createOwner();
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        for (const body of [
            { title: { fa: "<script>alert(1)</script>" } },
            { title: { fa: "a‮b" } },
            { seo: { fa: { description: "<img src=x onerror=alert(1)>" } } },
            { title: { fa: "a\u0000b" } },
        ]) {
            const res = await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, body);
            res.assertStatus(422);
        }
        const create = await adminPost(client, owner, "/api/v1/admin/pages", {
            preset: "blank",
            title: { fa: "</title><script>" },
        });
        create.assertStatus(422);
        const slug = await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { slug: "../../etc/passwd" });
        slug.assertStatus(200);
        assert.equal(data(slug.body()).slug, "etc-passwd");
        const bad = await adminGet(client, owner, "/api/v1/admin/pages/abc");
        bad.assertStatus(404);
        const huge = await adminGet(client, owner, "/api/v1/admin/pages/99999999999999999999");
        huge.assertStatus(404);
    });

    test("the 200-page limit counts trashed pages", async ({ client, assert }) => {
        const owner = await createOwner();
        await insertBarePages(200);
        const res = await adminPost(client, owner, "/api/v1/admin/pages", { preset: "blank", title: { fa: "یکی بیشتر" } });
        res.assertStatus(422);
        assert.equal(errorCode(res.body()), "E_PAGES_LIMIT");
    });

    test("two concurrent creates at 199 pages: one is created, the other hits the limit", async ({ client, assert }) => {
        const owner = await createOwner();
        await insertBarePages(199);
        const results = await Promise.all(
            ["یک", "دو"].map((fa) => adminPost(client, owner, "/api/v1/admin/pages", { preset: "blank", title: { fa } })),
        );
        assert.sameMembers(
            results.map((res) => res.status()),
            [201, 422],
        );
        const total = await db.from("shop_pages").where("tenant_id", TEST_TENANT_ID).count("* as total");
        assert.equal(Number(total[0]!.total), 200);
    });

    test("a page's version pointers can only name its own versions (composite foreign keys)", async ({ client, assert }) => {
        const owner = await createOwner();
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        const sibling = await createPageApi(client, owner, { preset: "blank", title: { fa: "دیگری" } });
        await markPublished(sibling.id);
        const foreign = await insertForeignPage();
        const admin = db.connection("postgres_admin");
        const now = DateTime.utc().toSQL()!;
        const [foreignVersion] = (await admin
            .table("shop_page_versions")
            .insert({
                tenant_id: OTHER_TENANT_ID,
                page_id: foreign,
                number: 1,
                document: JSON.stringify({ schema: 1, template: "bazaar", page: { zones: { main: [] }, settings: {} } }),
                document_hash: "2".repeat(64),
                created_at: now,
            })
            .returning("id")) as Array<{ id: number }>;
        const siblingVersion = (await admin.from("shop_pages").where("id", sibling.id).first()).published_version_id;

        for (const versionId of [Number(foreignVersion!.id), Number(siblingVersion)]) {
            await assert.rejects(
                () => admin.from("shop_pages").where("id", page.id).update({ published_version_id: versionId }),
                /shop_pages_published_version_fk/,
            );
            await assert.rejects(
                () =>
                    admin.table("shop_page_versions").insert({
                        tenant_id: TEST_TENANT_ID,
                        page_id: page.id,
                        number: 1,
                        document: JSON.stringify({ schema: 1, template: "bazaar", page: { zones: {}, settings: {} } }),
                        document_hash: "3".repeat(64),
                        restored_from_id: versionId,
                        created_at: now,
                    }),
                /shop_page_versions_restored_from_fk/,
            );
        }
        /** Its own version is fine, and deleting a version nulls only the pointer. */
        await markPublished(page.id);
        const own = (await admin.from("shop_pages").where("id", page.id).first()).published_version_id;
        await admin.from("shop_page_versions").where("id", own).delete();
        const after = await admin.from("shop_pages").where("id", page.id).first();
        assert.isNull(after.published_version_id);
        assert.equal(Number(after.tenant_id), TEST_TENANT_ID);
    });

    test("a pending scheduled publish that links to a page counts as a reference", async ({ client, assert }) => {
        const owner = await createOwner();
        const target = await createPageApi(client, owner, { preset: "blank", title: { fa: "مقصد" } });
        const linking = await createPageApi(client, owner, { preset: "blank", title: { fa: "پیوند" } });
        await db
            .connection("postgres_admin")
            .from("shop_pages")
            .where("id", linking.id)
            .update({
                scheduled_publish_at: DateTime.utc().plus({ days: 1 }).toSQL(),
                scheduled_document: JSON.stringify({
                    schema: 1,
                    template: "bazaar",
                    page: {
                        zones: {
                            main: [
                                {
                                    id: "s_cta_000001",
                                    type: "bazaar.rich_text",
                                    v: 1,
                                    settings: {
                                        body: {
                                            fa: {
                                                v: 1,
                                                blocks: [
                                                    {
                                                        t: "p",
                                                        runs: [{ text: "x", link: { v: 1, kind: "shop_page", id: target.id } }],
                                                    },
                                                ],
                                            },
                                        },
                                    },
                                },
                            ],
                        },
                        settings: {},
                    },
                }),
            });
        const res = await adminGet(client, owner, `/api/v1/admin/pages/${target.id}/references`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const refs = res.body().data as Array<{ surface: string; page_id: number }>;
        assert.deepEqual(
            refs.map((ref) => [ref.surface, ref.page_id]),
            [["page_scheduled", linking.id]],
        );
        (await adminDelete(client, owner, `/api/v1/admin/pages/${target.id}`)).assertStatus(204);
        const permanent = await adminDelete(client, owner, `/api/v1/admin/pages/${target.id}/permanent`);
        permanent.assertStatus(409);
        assert.equal(errorCode(permanent.body()), "E_PAGE_REFERENCED");
    });

    test("visibility: 409 before the first publish; display status for every state", async ({ client, assert }) => {
        const owner = await createOwner();
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        const early = await adminPost(client, owner, `/api/v1/admin/pages/${page.id}/visibility`, { visible: true });
        early.assertStatus(409);
        assert.equal(errorCode(early.body()), "E_PAGE_NEVER_PUBLISHED");
        assert.equal(page.display_status, "draft");

        await markPublished(page.id, true);
        const status = async () => data((await adminGet(client, owner, `/api/v1/admin/pages/${page.id}`)).body()).display_status;
        assert.equal(await status(), "published");

        const hide = await adminPost(client, owner, `/api/v1/admin/pages/${page.id}/visibility`, { visible: false });
        hide.assertStatus(200);
        hide.assertAgainstApiSpec();
        assert.equal(data(hide.body()).display_status, "hidden");
        assert.equal(await pageAuditCount("pages.visibility"), 1);
        (await adminPost(client, owner, `/api/v1/admin/pages/${page.id}/visibility`, { visible: false })).assertStatus(200);
        assert.equal(await pageAuditCount("pages.visibility"), 1, "the same value is a no-op");

        await db
            .connection("postgres_admin")
            .from("shop_pages")
            .where("id", page.id)
            .update({ scheduled_publish_at: DateTime.utc().plus({ days: 1 }).toSQL() });
        assert.equal(await status(), "scheduled");

        (await adminDelete(client, owner, `/api/v1/admin/pages/${page.id}`)).assertStatus(204);
        assert.equal(await status(), "trashed");
        const trashed = await adminPost(client, owner, `/api/v1/admin/pages/${page.id}/visibility`, { visible: true });
        assert.equal(errorCode(trashed.body()), "E_PAGE_TRASHED");
    });

    test("trash, restore and duplicate", async ({ client, assert }) => {
        const owner = await createOwner();
        const page = await createPageApi(client, owner, { preset: "faq", title: { fa: "پرسش‌ها", en: "FAQ" } });
        await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { seo: { fa: { title: "سئو" } }, noindex: true });
        await markPublished(page.id, false);

        (await adminDelete(client, owner, `/api/v1/admin/pages/${page.id}`)).assertStatus(204);
        assert.equal(await pageAuditCount("pages.trash"), 1);
        const trashTab = await adminGet(client, owner, "/api/v1/admin/pages?status=trash");
        assert.lengthOf(trashTab.body().data, 1);
        const slugHeld = await adminGet(client, owner, "/api/v1/admin/pages/slug-check?slug=faq");
        assert.equal(slugHeld.body().data.reason, "taken", "the trash frees no slug");

        const restored = await adminPost(client, owner, `/api/v1/admin/pages/${page.id}/restore`);
        restored.assertStatus(200);
        restored.assertAgainstApiSpec();
        assert.equal(data(restored.body()).display_status, "hidden", "back to its previous state");

        const copy = await adminPost(client, owner, `/api/v1/admin/pages/${page.id}/duplicate`);
        copy.assertStatus(201);
        copy.assertAgainstApiSpec();
        const duplicate = data(copy.body());
        assert.equal(duplicate.slug, "faq-2");
        assert.deepEqual(duplicate.title, { fa: "پرسش‌ها (کپی)", en: "FAQ (copy)" });
        assert.equal(duplicate.display_status, "draft");
        assert.deepEqual(duplicate.seo.fa, { title: null, description: null });
        const [source, target] = await Promise.all([
            db.from("shop_pages").where("id", page.id).first(),
            db.from("shop_pages").where("id", duplicate.id).first(),
        ]);
        assert.isTrue(target.noindex);
        const ids = (row: { draft: { page: { zones: { main: { id: string }[] } } } }) =>
            row.draft.page.zones.main.map((s) => s.id);
        assert.lengthOf(ids(target), ids(source).length);
        assert.isFalse(
            ids(target).some((id: string) => ids(source).includes(id)),
            "fresh section ids",
        );
    });

    test("delete permanently: only from the trash, refused while the footer links to the page, then frees the slugs", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const page = await createPageApi(client, owner, { preset: "terms", title: { fa: "قوانین" } });
        (await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { slug: "rules" })).assertStatus(200);

        const notTrashed = await adminDelete(client, owner, `/api/v1/admin/pages/${page.id}/permanent`);
        notTrashed.assertStatus(409);
        assert.equal(errorCode(notTrashed.body()), "E_PAGE_NOT_TRASHED");

        const design = structuredClone(defaultDesign(BAZAAR_MANIFEST));
        const footer = design.site.zones.footer!.find((section) => section.type === "bazaar.footer_links")!;
        (footer.settings.columns as { links: unknown[] }[])[0]!.links.push({
            id: "l_terms_001",
            link: { v: 1, kind: "shop_page", id: page.id },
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

        const refs = await adminGet(client, owner, `/api/v1/admin/pages/${page.id}/references`);
        refs.assertStatus(200);
        refs.assertAgainstApiSpec();
        assert.deepEqual(
            refs
                .body()
                .data.map((ref: { surface: string; page_key: string; section_id: string }) => [
                    ref.surface,
                    ref.page_key,
                    ref.section_id,
                ]),
            [["design_draft", "footer", "d_footer_links"]],
        );

        (await adminDelete(client, owner, `/api/v1/admin/pages/${page.id}`)).assertStatus(204);
        const referenced = await adminDelete(client, owner, `/api/v1/admin/pages/${page.id}/permanent`);
        referenced.assertStatus(409);
        assert.equal(errorCode(referenced.body()), "E_PAGE_REFERENCED");
        assert.lengthOf(referenced.body().errors[0].references, 1);

        await db.connection("postgres_admin").from("storefront_designs").where("tenant_id", TEST_TENANT_ID).delete();
        const gone = await adminDelete(client, owner, `/api/v1/admin/pages/${page.id}/permanent`);
        gone.assertStatus(204);
        assert.equal(await pageAuditCount("pages.delete"), 1);
        for (const slug of ["terms", "rules"]) {
            const check = await adminGet(client, owner, `/api/v1/admin/pages/slug-check?slug=${slug}`);
            assert.isTrue(check.body().data.available, slug);
        }
        (await adminGet(client, owner, `/api/v1/admin/pages/${page.id}`)).assertStatus(404);
    });

    test("the recommended bundle is idempotent", async ({ client, assert }) => {
        const owner = await createOwner();
        await createPageApi(client, owner, { preset: "about", title: { fa: "درباره ما" } });
        const first = await adminPost(client, owner, "/api/v1/admin/pages/recommended");
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        assert.deepEqual(
            first.body().data.created.map((page: AdminPageBody) => page.slug),
            ["contact", "terms", "privacy", "returns", "shipping"],
        );
        assert.deepEqual(first.body().data.skipped, ["about"]);
        const second = await adminPost(client, owner, "/api/v1/admin/pages/recommended");
        assert.lengthOf(second.body().data.created, 0);
        assert.lengthOf(second.body().data.skipped, 6);
        assert.equal(await pageAuditCount("pages.create_recommended"), 1);
    });

    test("the recommended bundle creates only the presets the owner picked", async ({ client, assert }) => {
        const owner = await createOwner();
        const picked = await adminPost(client, owner, "/api/v1/admin/pages/recommended", {
            presets: ["terms", "contact", "landing"],
        });
        picked.assertStatus(200);
        picked.assertAgainstApiSpec();
        assert.deepEqual(
            picked.body().data.created.map((page: AdminPageBody) => page.slug),
            ["contact", "terms"],
        );
        assert.deepEqual(picked.body().data.skipped, ["landing"]);
        const again = await adminPost(client, owner, "/api/v1/admin/pages/recommended", { presets: ["contact", "about"] });
        assert.deepEqual(
            again.body().data.created.map((page: AdminPageBody) => page.slug),
            ["about"],
        );
        assert.deepEqual(again.body().data.skipped, ["contact"]);
        const empty = await adminPost(client, owner, "/api/v1/admin/pages/recommended", { presets: [] });
        empty.assertStatus(422);
    });

    test("a template that cannot design pages: create is 409, reading and meta edits still work", async ({ client, assert }) => {
        const owner = await createOwner();
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        await useTemplate("default");
        await invalidateTenantResolution();
        const create = await adminPost(client, owner, "/api/v1/admin/pages", { preset: "blank", title: { fa: "x" } });
        create.assertStatus(409);
        assert.equal(errorCode(create.body()), "E_COMPOSER_NOT_COMPOSABLE");
        (await adminGet(client, owner, "/api/v1/admin/pages")).assertStatus(200);
        const edit = await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { title: { fa: "ویرایش" } });
        edit.assertStatus(200);
        assert.isFalse(edit.body().data.composable);
        const presets = await adminGet(client, owner, "/api/v1/admin/pages/presets");
        assert.lengthOf(presets.body().data, 0);
    });

    test("the OG image must be an image of this shop", async ({ client, assert }) => {
        const owner = await createOwner();
        const page = await createPageApi(client, owner, { preset: "blank", title: { fa: "صفحه" } });
        const foreign = await createForeignImage();
        const refused = await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { og_image_id: foreign });
        refused.assertStatus(422);
        assert.equal(errorCode(refused.body()), "E_PAGE_MEDIA_NOT_FOUND");
        const image = await createImage("og");
        const ok = await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { og_image_id: Number(image.id) });
        ok.assertStatus(200);
        assert.deepEqual(ok.body().data.og_image, { media_id: Number(image.id) });
        assert.equal(ok.body().data.og_image_url, image.url);
        const cleared = await adminPatch(client, owner, `/api/v1/admin/pages/${page.id}`, { og_image_id: null });
        assert.isNull(cleared.body().data.og_image);
    });

    test("another shop's pages are invisible (RLS + explicit tenant filter)", async ({ client, assert }) => {
        const owner = await createOwner();
        const foreign = await insertForeignPage("foreign-about");
        (await adminGet(client, owner, `/api/v1/admin/pages/${foreign}`)).assertStatus(404);
        (await adminPatch(client, owner, `/api/v1/admin/pages/${foreign}`, { title: { fa: "x" } })).assertStatus(404);
        (await adminDelete(client, owner, `/api/v1/admin/pages/${foreign}`)).assertStatus(404);
        const list = await adminGet(client, owner, "/api/v1/admin/pages");
        assert.lengthOf(list.body().data, 0);
        const check = await adminGet(client, owner, "/api/v1/admin/pages/slug-check?slug=foreign-about");
        assert.isTrue(check.body().data.available, "another shop's slug is free here");
        await createPageApi(client, owner, { preset: "blank", title: { fa: "x" }, slug: "foreign-about" });
    });
});
