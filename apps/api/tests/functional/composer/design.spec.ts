import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import type { DesignDocument } from "@raayti/composer";

import { bootstrapRoles } from "#services/db_roles";
import {
    auditCount,
    createCustomer,
    createOwner,
    createForeignImage,
    createImage,
    dropOtherTenant,
    ensureOtherTenant,
    homeMain,
    loadDraft,
    readyToWrite,
    startSession,
    tab,
    useTemplate,
} from "#tests/helpers/composer";

function issueCodes(body: unknown): string[] {
    const errors = (body as { errors?: Array<{ code?: string; issues?: Array<{ code: string }> }> }).errors ?? [];
    return errors.flatMap((error) => (error.issues ?? []).map((issue) => issue.code));
}

function code(body: unknown): string | undefined {
    return (body as { errors?: Array<{ code?: string }> }).errors?.[0]?.code;
}

async function editorFor(client: Parameters<typeof startSession>[0]) {
    const owner = await createOwner({ name: "Mina" });
    const editor = tab(client, await startSession(client, owner));
    return { owner, editor };
}

test.group("Composer draft: read + autosave", (group) => {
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

    test("GET materializes the default draft once, from today's branding", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const first = await editor.get("/api/v1/composer/design");
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        assert.equal(first.header("cache-control"), "no-store");
        const body = first.body() as {
            data: { document: DesignDocument; revision: number; published_version: null; has_unpublished_changes: boolean };
        };
        assert.equal(body.data.revision, 0);
        assert.isNull(body.data.published_version);
        assert.lengthOf(homeMain(body.data.document), 17);
        await editor.get("/api/v1/composer/design");
        const rows = await db.from("storefront_designs").count("* as total");
        assert.equal(Number(rows[0]!.total), 1);
    });

    test("writes need the lock and the current revision", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const { document } = await loadDraft(editor);
        const noLock = await editor.put("/api/v1/composer/design", { base_revision: 0, document });
        noLock.assertStatus(423);
        assert.equal(code(noLock.body()), "E_COMPOSER_NO_LOCK");

        (await editor.post("/api/v1/composer/lock")).assertStatus(200);
        const stale = await editor.put("/api/v1/composer/design", { base_revision: 7, document });
        stale.assertStatus(409);
        assert.equal(code(stale.body()), "E_COMPOSER_STALE");
    });

    test("another tab cannot write while this one holds the lock", async ({ client, assert }) => {
        const owner = await createOwner({ name: "Mina" });
        const session = await startSession(client, owner);
        const first = tab(client, session);
        const second = tab(client, session);
        const { document } = await readyToWrite(first);
        const res = await second.put("/api/v1/composer/design", { base_revision: 0, document });
        res.assertStatus(409);
        assert.equal(code(res.body()), "E_COMPOSER_LOCK_LOST");
    });

    test("a real change bumps the revision and is audited; the same document again is a no-op", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const { document } = await readyToWrite(editor);
        const main = homeMain(document);
        main.unshift(main.pop()!);
        const saved = await editor.put("/api/v1/composer/design", { base_revision: 0, document });
        saved.assertStatus(200);
        saved.assertAgainstApiSpec();
        const body = saved.body() as { data: { revision: number; document: DesignDocument; has_unpublished_changes: boolean } };
        assert.equal(body.data.revision, 1);
        assert.equal(homeMain(body.data.document)[0]!.id, "d_trust_strip");
        assert.equal(await auditCount("composer.draft.save"), 1);
        const audit = await db.from("admin_audit_log").where("action", "composer.draft.save").first();
        assert.deepEqual(audit.payload.pages, ["home"]);
        assert.notProperty(audit.payload, "document");

        const again = await editor.put("/api/v1/composer/design", { base_revision: 1, document: body.data.document });
        again.assertStatus(200);
        assert.equal((again.body() as { data: { revision: number } }).data.revision, 1);
        assert.equal(await auditCount("composer.draft.save"), 1);
    });

    test("normalization drops unknown setting keys", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const { document } = await readyToWrite(editor);
        homeMain(document)[1]!.settings.sneaky = "<script>";
        const res = await editor.put("/api/v1/composer/design", { base_revision: 0, document });
        res.assertStatus(200);
        assert.notProperty(homeMain((res.body() as { data: { document: DesignDocument } }).data.document)[1]!.settings, "sneaky");
    });

    const invalid: Array<[string, (doc: DesignDocument, ids: { foreign: number }) => void, string]> = [
        [
            "an unknown section type",
            (doc) => homeMain(doc).push({ id: "x_unknown", type: "bazaar.nope", v: 1, settings: {} }),
            "unknown_section_type",
        ],
        [
            "a section in a locked zone",
            (doc) => (doc.pages.home!.zones.header = [{ id: "x_header", type: "bazaar.shortcuts", v: 1, settings: {} }]),
            "locked_zone",
        ],
        [
            "a section from another page",
            (doc) => homeMain(doc).push({ id: "x_specs1", type: "bazaar.pdp_specs", v: 1, settings: {} }),
            "section_not_allowed_on_page",
        ],
        [
            "a second unique section",
            (doc) => homeMain(doc).push({ id: "x_strip2", type: "bazaar.promo_strip", v: 1, settings: {} }),
            "max_per_page",
        ],
        [
            "26 sections",
            (doc) => {
                for (let i = 0; i < 9; i += 1)
                    homeMain(doc).push({ id: `x_tiles_${i}`, type: "bazaar.promo_tiles", v: 1, settings: {} });
            },
            "page_max_sections",
        ],
        ["a removed required section", (doc) => (doc.pages.product!.zones.details = []), "required_section_missing"],
        ["a bad setting value", (doc) => (homeMain(doc)[1]!.settings.divider_before = "huge"), "setting_invalid"],
        ["a bad theme colour", (doc) => (doc.theme.brand_color = "red;}body{display:none"), "theme_invalid"],
        ["an overlong shop name", (doc) => (doc.theme.identity.name = "x".repeat(121)), "text_too_long"],
        ["HTML in text", (doc) => (doc.theme.identity.tagline = "<b>sale</b>"), "text_html"],
        ["a script tag", (doc) => (doc.theme.identity.name = "<script>alert(1)</script>"), "text_html"],
        ["a bidi override", (doc) => (doc.theme.identity.name = `abc${String.fromCodePoint(0x202e)}def`), "text_control_chars"],
        ["another shop's media", (doc, ids) => (doc.theme.identity.logo = { media_id: ids.foreign }), "media_not_found"],
    ];
    for (const [name, mutate, expected] of invalid) {
        test(`refuses ${name} (422 ${expected})`, async ({ client, assert }) => {
            const { editor } = await editorFor(client);
            const foreign = await createForeignImage();
            const { document } = await readyToWrite(editor);
            mutate(document, { foreign });
            const res = await editor.put("/api/v1/composer/design", { base_revision: 0, document });
            res.assertStatus(422);
            assert.equal(code(res.body()), "E_COMPOSER_INVALID");
            assert.include(issueCodes(res.body()), expected);
        });
    }

    for (const link of ["javascript:alert(1)", "//evil.com", "data:text/html,x", "/\\evil.com"]) {
        test(`refuses the slide link ${link}`, async ({ client, assert }) => {
            const { editor } = await editorFor(client);
            const image = await createImage();
            const { document } = await readyToWrite(editor);
            homeMain(document)[0]!.settings = {
                source: null,
                slides: [{ id: "sl_slide1", image: { media_id: Number(image.id) }, link, alt: { fa: "بنر" } }],
            };
            const res = await editor.put("/api/v1/composer/design", { base_revision: 0, document });
            res.assertStatus(422);
            assert.include(issueCodes(res.body()), "link_invalid");
        });
    }

    for (const link of ["/category/x", "https://x.ir"]) {
        test(`accepts the slide link ${link} and the shop's own image`, async ({ client }) => {
            const { editor } = await editorFor(client);
            const image = await createImage();
            const { document } = await readyToWrite(editor);
            homeMain(document)[0]!.settings = {
                source: null,
                slides: [{ id: "sl_slide1", image: { media_id: Number(image.id) }, link, alt: { fa: "بنر" } }],
            };
            (await editor.put("/api/v1/composer/design", { base_revision: 0, document })).assertStatus(200);
        });
    }

    test("refuses a document over 256 KB with 413", async ({ client }) => {
        const { editor } = await editorFor(client);
        const { document } = await readyToWrite(editor);
        const padded = { ...document, padding: "x".repeat(270_000) };
        (await editor.put("/api/v1/composer/design", { base_revision: 0, document: padded })).assertStatus(413);
    });
});

test.group("Composer publish, versions, rollback", (group) => {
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

    test("publish creates version 1, projects the theme, busts the shopper caches; drafts stay private", async ({
        client,
        assert,
    }) => {
        const { editor } = await editorFor(client);
        const before = await client.get("/api/v1/storefront/design?template=bazaar");
        before.assertStatus(200);
        before.assertAgainstApiSpec();
        assert.isNull((before.body() as { data: unknown }).data);

        const { document } = await readyToWrite(editor);
        homeMain(document).reverse();
        document.theme.identity.name = "ولتا";
        document.theme.corners = "round";
        (await editor.put("/api/v1/composer/design", { base_revision: 0, document })).assertStatus(200);

        /** The draft is invisible to shoppers until published. */
        assert.isNull(((await client.get("/api/v1/storefront/design")).body() as { data: unknown }).data);

        const published = await editor.post("/api/v1/composer/publish", { base_revision: 1, note: "Spring layout" });
        published.assertStatus(201);
        published.assertAgainstApiSpec();
        assert.equal((published.body() as { data: { version: { number: number } } }).data.version.number, 1);
        assert.equal(await auditCount("composer.publish"), 1);

        const live = await client.get("/api/v1/storefront/design");
        live.assertStatus(200);
        live.assertAgainstApiSpec();
        const liveDoc = (live.body() as { data: { document: DesignDocument } }).data.document;
        assert.equal(homeMain(liveDoc)[0]!.id, "d_trust_strip");

        const tenant = await client.get("/api/v1/storefront/tenant");
        assert.equal((tenant.body() as { data: { branding: { name: string } } }).data.branding.name, "ولتا");
        const corners = await db.from("settings").where("group_key", "branding").where("key", "corners").first();
        assert.equal(corners.value, "round");

        /** A later draft edit stays invisible to shoppers. */
        homeMain(document).reverse();
        (await editor.put("/api/v1/composer/design", { base_revision: 1, document })).assertStatus(200);
        const stillLive = (await client.get("/api/v1/storefront/design")).body() as { data: { document: DesignDocument } };
        assert.equal(homeMain(stillLive.data.document)[0]!.id, "d_trust_strip");
    });

    test("republishing what is live writes nothing", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        await readyToWrite(editor);
        (await editor.post("/api/v1/composer/publish", { base_revision: 0 })).assertStatus(201);
        const again = await editor.post("/api/v1/composer/publish", { base_revision: 0 });
        again.assertStatus(200);
        again.assertAgainstApiSpec();
        assert.isFalse((again.body() as { data: { created: boolean } }).data.created);
        assert.equal(await auditCount("composer.publish"), 1);
    });

    test("the admin status reports the draft, who is editing, recent versions and the live look", async ({ client, assert }) => {
        const { owner, editor } = await editorFor(client);
        const status = async () => {
            const res = await client.get("/api/v1/admin/composer/status").withGuard("api").loginAs(owner);
            res.assertStatus(200);
            res.assertAgainstApiSpec();
            return (res.body() as { data: Record<string, any> }).data;
        };

        const fresh = await status();
        assert.isNull(fresh.published);
        assert.isNull(fresh.editing);
        assert.equal(fresh.version_count, 0);
        assert.deepEqual(fresh.recent_versions, []);
        assert.equal(fresh.page_sections.home, 17);
        assert.isAbove(fresh.page_sections.product, 0);
        assert.isAbove(fresh.page_sections.listing, 0);
        assert.match(fresh.look.brand_color, /^(#|oklch)/);

        const { document } = await readyToWrite(editor);
        const editing = await status();
        assert.equal(editing.editing.by.name, "Mina");
        assert.isString(editing.editing.since);

        homeMain(document)[0]!.hidden = { mobile: true, desktop: true };
        document.theme.identity.name = "ولتا";
        (await editor.put("/api/v1/composer/design", { base_revision: 0, document })).assertStatus(200);
        (await editor.post("/api/v1/composer/publish", { base_revision: 1, note: "Spring" })).assertStatus(201);
        homeMain(document).reverse();
        (await editor.put("/api/v1/composer/design", { base_revision: 1, document })).assertStatus(200);
        (await editor.post("/api/v1/composer/publish", { base_revision: 2 })).assertStatus(201);
        homeMain(document).reverse();
        (await editor.put("/api/v1/composer/design", { base_revision: 2, document })).assertStatus(200);
        (await editor.delete("/api/v1/composer/lock")).assertStatus(204);

        const after = await status();
        assert.equal(after.published.number, 2);
        assert.equal(after.published.published_by.name, "Mina");
        assert.isTrue(after.has_unpublished_changes);
        assert.equal(after.draft_updated_by.name, "Mina");
        assert.isNull(after.editing, "a released lock is nobody editing");
        assert.equal(after.version_count, 2);
        assert.deepEqual(
            after.recent_versions.map((v: { number: number; is_current: boolean }) => [v.number, v.is_current]),
            [
                [2, true],
                [1, false],
            ],
        );
        assert.equal(after.recent_versions[1].note, "Spring");
        assert.equal(after.look.name, "ولتا");
        assert.equal(after.page_sections.home, 16, "a section hidden on both devices is not counted");
    });

    test("the admin status of a template the Composer cannot edit is empty", async ({ client, assert }) => {
        const owner = await createOwner();
        await useTemplate("default");
        const res = await client.get("/api/v1/admin/composer/status").withGuard("api").loginAs(owner);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = (res.body() as { data: Record<string, unknown> }).data;
        assert.isFalse(data.composable);
        assert.deepEqual(data.recent_versions, []);
        assert.isNull(data.look);
        assert.isNull(data.page_sections);
        assert.isNull(data.editing);
    });

    test("restore publishes a copy as a new version and resets the draft", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const { document } = await readyToWrite(editor);
        (await editor.post("/api/v1/composer/publish", { base_revision: 0 })).assertStatus(201);
        homeMain(document).reverse();
        (await editor.put("/api/v1/composer/design", { base_revision: 0, document })).assertStatus(200);
        (await editor.post("/api/v1/composer/publish", { base_revision: 1 })).assertStatus(201);

        const list = await editor.get("/api/v1/composer/versions");
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        const versions = (list.body() as { data: Array<{ id: number; number: number; is_current: boolean }> }).data;
        assert.deepEqual(
            versions.map((v) => v.number),
            [2, 1],
        );
        const first = versions.find((v) => v.number === 1)!;

        const preview = await editor.get(`/api/v1/composer/versions/${first.id}`);
        preview.assertStatus(200);
        preview.assertAgainstApiSpec();

        const restored = await editor.post(`/api/v1/composer/versions/${first.id}/restore`, { base_revision: 1 });
        restored.assertStatus(201);
        restored.assertAgainstApiSpec();
        const body = restored.body() as { data: { version: { number: number }; document: DesignDocument; revision: number } };
        assert.equal(body.data.version.number, 3);
        assert.equal(homeMain(body.data.document)[0]!.id, "d_hero");
        const row = await db.from("storefront_design_versions").where("number", 3).first();
        assert.equal(Number(row.restored_from_id), first.id);
        assert.equal(row.source, "restore");
        assert.equal(await auditCount("composer.restore"), 1);
        const draft = await loadDraft(editor);
        assert.equal(homeMain(draft.document)[0]!.id, "d_hero");
    });

    test("another shop's version id is not found", async ({ client }) => {
        const { editor } = await editorFor(client);
        await readyToWrite(editor);
        const [row] = (await db
            .connection("postgres_admin")
            .table("storefront_design_versions")
            .insert({
                tenant_id: 100_093,
                template_key: "bazaar",
                number: 1,
                document: JSON.stringify({}),
                document_hash: "0".repeat(64),
                source: "publish",
            })
            .returning("id")) as Array<{ id: number }>;
        (await editor.get(`/api/v1/composer/versions/${row!.id}`)).assertStatus(404);
        (await editor.post(`/api/v1/composer/versions/${row!.id}/restore`, { base_revision: 0 })).assertStatus(404);
    });

    test("discard resets the draft to what shoppers see", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const { document } = await readyToWrite(editor);
        homeMain(document).reverse();
        (await editor.put("/api/v1/composer/design", { base_revision: 0, document })).assertStatus(200);
        const res = await editor.post("/api/v1/composer/design/discard", { base_revision: 1 });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(homeMain((res.body() as { data: { document: DesignDocument } }).data.document)[0]!.id, "d_hero");
        assert.equal(await auditCount("composer.draft.discard"), 1);
    });
});

test.group("Composer published design (shopper read, cached)", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
    });

    test("cold miss populates, warm hit serves the cache, publish invalidates", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const { document } = await readyToWrite(editor);
        (await editor.post("/api/v1/composer/publish", { base_revision: 0 })).assertStatus(201);

        const cold = await client.get("/api/v1/storefront/design");
        cold.assertStatus(200);
        cold.assertAgainstApiSpec();
        /** Tamper with the stored version behind the cache's back: a warm hit must not see it. */
        await db.from("storefront_design_versions").update({ document: JSON.stringify({ ...document, pages: {} }) });
        const warm = await client.get("/api/v1/storefront/design");
        warm.assertAgainstApiSpec();
        assert.deepEqual(warm.body(), cold.body());

        homeMain(document).reverse();
        (await editor.put("/api/v1/composer/design", { base_revision: 0, document })).assertStatus(200);
        (await editor.post("/api/v1/composer/publish", { base_revision: 1 })).assertStatus(201);
        const fresh = await client.get("/api/v1/storefront/design");
        fresh.assertAgainstApiSpec();
        assert.equal(homeMain((fresh.body() as { data: { document: DesignDocument } }).data.document)[0]!.id, "d_trust_strip");
    });

    test("slide schedules are applied per request and references resolve", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const image = await createImage("hero");
        const { document } = await readyToWrite(editor);
        const past = new Date(Date.now() - 3_600_000).toISOString();
        const future = new Date(Date.now() + 3_600_000).toISOString();
        homeMain(document)[0]!.settings = {
            source: null,
            fallback: "products",
            slides: [
                { id: "sl_live01", image: { media_id: Number(image.id) }, link: "/deals", alt: { fa: "حراج" } },
                { id: "sl_later1", image: { media_id: Number(image.id) }, link: null, alt: { fa: "بعدا" }, starts_at: future },
                { id: "sl_gone01", image: { media_id: Number(image.id) }, link: null, alt: { fa: "تمام" }, ends_at: past },
            ],
        };
        (await editor.put("/api/v1/composer/design", { base_revision: 0, document })).assertStatus(200);
        (await editor.post("/api/v1/composer/publish", { base_revision: 1 })).assertStatus(201);
        const res = await client.get("/api/v1/storefront/design");
        res.assertAgainstApiSpec();
        const body = res.body() as { data: { document: DesignDocument; refs: { media: Record<string, { url: string }> } } };
        const slides = homeMain(body.data.document)[0]!.settings.slides as Array<{ id: string }>;
        assert.deepEqual(
            slides.map((s) => s.id),
            ["sl_live01"],
        );
        assert.equal(body.data.refs.media[String(image.id)]!.url, image.url);
    });

    test("a template without a manifest gets null", async ({ client, assert }) => {
        await useTemplate("default");
        const res = await client.get("/api/v1/storefront/design");
        res.assertStatus(200);
        assert.isNull((res.body() as { data: unknown }).data);
    });
});

test.group("Composer edit lock", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
    });

    test("acquire, refuse a second editor with the holder's name, heartbeat, take over, lose, release", async ({
        client,
        assert,
    }) => {
        const mina = await createOwner({ name: "Mina" });
        const sara = await createOwner({ name: "Sara" });
        const first = tab(client, await startSession(client, mina));
        const second = tab(client, await startSession(client, sara));

        const acquired = await first.post("/api/v1/composer/lock");
        acquired.assertStatus(200);
        acquired.assertAgainstApiSpec();
        assert.isTrue((acquired.body() as { data: { held_by_me: boolean } }).data.held_by_me);

        const refused = await second.post("/api/v1/composer/lock");
        refused.assertStatus(423);
        assert.equal(code(refused.body()), "E_COMPOSER_LOCKED");
        assert.equal((refused.body() as { errors: Array<{ holder: { name: string } }> }).errors[0]!.holder.name, "Mina");

        const beat = await first.post("/api/v1/composer/lock/heartbeat");
        beat.assertStatus(200);
        beat.assertAgainstApiSpec();

        const taken = await second.post("/api/v1/composer/lock/takeover");
        taken.assertStatus(200);
        taken.assertAgainstApiSpec();
        assert.equal(await auditCount("composer.lock.takeover"), 1);

        const lost = await first.post("/api/v1/composer/lock/heartbeat");
        lost.assertStatus(409);
        assert.equal(code(lost.body()), "E_COMPOSER_LOCK_LOST");
        assert.equal((lost.body() as { errors: Array<{ holder: { name: string } }> }).errors[0]!.holder.name, "Sara");

        (await second.delete("/api/v1/composer/lock")).assertStatus(204);
        (await first.post("/api/v1/composer/lock")).assertStatus(200);
    });

    test("a lock without a heartbeat for 60 seconds is free", async ({ client }) => {
        const mina = await createOwner();
        const sara = await createOwner();
        const first = tab(client, await startSession(client, mina));
        const second = tab(client, await startSession(client, sara));
        (await first.post("/api/v1/composer/lock")).assertStatus(200);
        await db.from("composer_locks").update({ heartbeat_at: new Date(Date.now() - 61_000).toISOString() });
        (await second.post("/api/v1/composer/lock")).assertStatus(200);
    });

    test("pickers, samples and the media library answer editors", async ({ client }) => {
        const mina = await createOwner();
        const editor = tab(client, await startSession(client, mina));
        await createImage("lib");
        for (const url of [
            "/api/v1/composer/pickers/collections?q=x",
            "/api/v1/composer/pickers/categories",
            "/api/v1/composer/samples",
            "/api/v1/composer/media?type=image",
        ]) {
            const res = await editor.get(url);
            res.assertStatus(200);
            res.assertAgainstApiSpec();
        }
    });

    test("writes need a tab id", async ({ client }) => {
        const mina = await createOwner();
        const session = await startSession(client, mina);
        (await client.post("/api/v1/composer/lock").header("X-Raayti-Editor", session).json({})).assertStatus(400);
    });
});

test.group("Composer row-level security", (group) => {
    /** The production NOBYPASSRLS role the checks below switch to: a fresh test server (CI) has none until it is created. */
    group.setup(async () => {
        await bootstrapRoles(db.connection(), {
            appUser: "raayti_app",
            appPassword: "raayti_app",
            adminUser: "raayti_admin",
            adminPassword: "raayti_admin",
        });
    });
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
    });

    test("raayti_app sees no Composer rows without the tenant GUC or under another tenant", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        await readyToWrite(editor);
        (await editor.post("/api/v1/composer/publish", { base_revision: 0 })).assertStatus(201);
        const tables = [
            "storefront_designs",
            "storefront_design_versions",
            "composer_sessions",
            "composer_locks",
            "composer_handoff_tokens",
        ];
        for (const table of tables) {
            const counts = await db.transaction(async (trx) => {
                /** Grants follow the deploy's role bootstrap; the test database is migrated by the superuser. */
                await trx.rawQuery(`GRANT SELECT ON ${table} TO raayti_app`);
                await trx.rawQuery("SET LOCAL ROLE raayti_app");
                await trx.rawQuery("SELECT set_config('app.current_tenant', '', true)");
                const none = await trx.rawQuery(`SELECT count(*)::int AS count FROM ${table}`);
                await trx.rawQuery("SELECT set_config('app.current_tenant', '100093', true)");
                const other = await trx.rawQuery(`SELECT count(*)::int AS count FROM ${table}`);
                await trx.rawQuery("SELECT set_config('app.current_tenant', '100000', true)");
                const own = await trx.rawQuery(`SELECT count(*)::int AS count FROM ${table}`);
                return [none.rows[0].count, other.rows[0].count, own.rows[0].count];
            });
            assert.equal(counts[0], 0, `${table} without GUC`);
            assert.equal(counts[1], 0, `${table} under another tenant`);
            assert.isAbove(counts[2], 0, `${table} under its own tenant`);
        }
    });
});

test.group("Composer owners", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
    });

    test("/auth/me says owner for an admin account and not for a customer; no permission list", async ({ client, assert }) => {
        const owner = await createOwner({ name: "Owner" });
        const me = await client.get("/api/v1/auth/me").withGuard("api").loginAs(owner);
        me.assertStatus(200);
        me.assertAgainstApiSpec();
        const body = me.body() as Record<string, unknown>;
        assert.isTrue(body.is_shop_owner);
        assert.notProperty(body, "permissions");

        const shopper = await createCustomer();
        const theirs = await client.get("/api/v1/auth/me").withGuard("api").loginAs(shopper);
        theirs.assertStatus(200);
        assert.isFalse((theirs.body() as { is_shop_owner: boolean }).is_shop_owner);
    });

    test("the staff and permission endpoints are gone", async ({ client }) => {
        const owner = await createOwner();
        (await client.get("/api/v1/admin/staff").withGuard("api").loginAs(owner)).assertStatus(404);
        (
            await client
                .put(`/api/v1/admin/staff/${owner.id}/permissions`)
                .withGuard("api")
                .loginAs(owner)
                .json({ permissions: [] })
        ).assertStatus(404);
    });

    test("an admin account is always an owner: the database pins the flag to the role", async ({ assert }) => {
        const owner = await createOwner();
        assert.isTrue(owner.isShopOwner);
        await db.from("users").where("id", Number(owner.id)).update({ is_shop_owner: false });
        assert.isTrue((await db.from("users").where("id", Number(owner.id)).first()).is_shop_owner);
        const shopper = await createCustomer();
        await db.from("users").where("id", Number(shopper.id)).update({ is_shop_owner: true });
        assert.isFalse((await db.from("users").where("id", Number(shopper.id)).first()).is_shop_owner);
    });

    test("the status card reports what is live", async ({ client, assert }) => {
        const owner = await createOwner();
        const res = await client.get("/api/v1/admin/composer/status").withGuard("api").loginAs(owner);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isTrue((res.body() as { data: { composable: boolean } }).data.composable);
        assert.property((res.body() as { data: object }).data, "draft_updated_at");
    });
});
