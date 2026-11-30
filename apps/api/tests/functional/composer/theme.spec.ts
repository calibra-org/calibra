import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { DesignDocument } from "@calibra/composer";
import { test } from "@japa/runner";

import SettingsService from "#services/settings_service";
import { BRANDING_GROUP } from "#services/storefront_branding_service";
import {
    auditCount,
    createAdmin,
    createForeignImage,
    createImage,
    dropOtherTenant,
    ensureOtherTenant,
    readyToWrite,
    startSession,
    tab,
    useTemplate,
} from "#tests/helpers/composer";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * The Composer theme ↔ the shop's `branding` settings: a first draft inherits today's branding, a
 * publish projects the theme back (the public `GET /storefront/tenant` payload the proxy and the
 * default template read), theme values outside the vetted options are refused, and the retired
 * admin branding PATCH can no longer bypass draft and publish.
 */

interface TenantBranding {
    name: string;
    tagline: string;
    font: string;
    logoUrl: string | null;
    corners?: string;
    neutral?: string;
    palette: Record<string, string>;
}

function issueCodes(body: unknown): string[] {
    const errors = (body as { errors?: Array<{ issues?: Array<{ code: string }> }> }).errors ?? [];
    return errors.flatMap((error) => (error.issues ?? []).map((issue) => issue.code));
}

async function setBranding(values: Record<string, [unknown, "string" | "json"]>): Promise<void> {
    await runInTestTenant(async () => {
        const settings = new SettingsService();
        for (const [key, [value, type]] of Object.entries(values)) await settings.set(BRANDING_GROUP, key, value, type);
    });
}

async function brandingRow(key: string): Promise<unknown> {
    const row = await db
        .connection("postgres_admin")
        .from("settings")
        .where("tenant_id", TEST_TENANT_ID)
        .where("group_key", BRANDING_GROUP)
        .where("key", key)
        .first();
    return row?.value ?? null;
}

async function editorFor(client: Parameters<typeof startSession>[0]) {
    const owner = await createAdmin({ owner: true, name: "Mina" });
    return tab(client, await startSession(client, owner));
}

test.group("Composer theme ↔ branding", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await ensureOtherTenant();
        await useTemplate("bazaar");
        await new SettingsService().clearCache();
        await cache.clear();
    });
    group.teardown(async () => {
        await useTemplate("default");
        await dropOtherTenant();
    });

    test("the shopper payload carries default corners and neutrals before anything is published", async ({ client, assert }) => {
        const res = await client.get("/api/v1/storefront/tenant");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const branding = (res.body() as { data: { branding: TenantBranding } }).data.branding;
        assert.equal(branding.corners, "soft");
        assert.equal(branding.neutral, "tinted");
    });

    test("a first draft inherits today's branding, so nothing changes until the merchant edits", async ({ client, assert }) => {
        const logo = await createImage("logo");
        await setBranding({
            name: ["ولتا", "string"],
            tagline: ["الکترونیک", "string"],
            palette_accent: ["oklch(58% 0.11 185)", "string"],
            font: ["lalezar", "string"],
            corners: ["round", "string"],
            neutral: ["warm", "string"],
            logo_media_id: [Number(logo.id), "json"],
        });
        const editor = await editorFor(client);
        const { document } = await readyToWrite(editor);
        assert.deepEqual(document.theme, {
            preset: null,
            brand_color: "oklch(58% 0.11 185)",
            neutral: "warm",
            corners: "round",
            fonts: "lalezar",
            identity: { name: "ولتا", tagline: "الکترونیک", logo: { media_id: Number(logo.id) }, favicon: null },
        });
    });

    test("a first draft ignores branding values the theme does not offer", async ({ client, assert }) => {
        await setBranding({
            palette_accent: ["rgb(1 2 3)", "string"],
            font: ["inter", "string"],
            corners: ["bevelled", "string"],
        });
        const editor = await editorFor(client);
        const { document } = await readyToWrite(editor);
        assert.equal(document.theme.fonts, "vazirmatn");
        assert.equal(document.theme.corners, "soft");
        assert.match(document.theme.brand_color, /^oklch\(/);
    });

    test("publish projects the whole theme into branding; the shopper payload follows", async ({ client, assert }) => {
        await setBranding({ palette_background: ["oklch(98% 0.01 90)", "string"] });
        const logo = await createImage("logo");
        const favicon = await createImage("favicon");
        const editor = await editorFor(client);
        const { document } = await readyToWrite(editor);
        document.theme = {
            preset: "terracotta_beauty",
            brand_color: "#c2410c",
            neutral: "warm",
            corners: "sharp",
            fonts: "kufi",
            identity: {
                name: "مهر",
                tagline: "زیبایی هر روز",
                logo: { media_id: Number(logo.id) },
                favicon: { media_id: Number(favicon.id) },
            },
        };
        const saved = await editor.put("/api/v1/composer/design", { base_revision: 0, document });
        saved.assertStatus(200);
        assert.equal(await brandingRow("palette_accent"), null, "a draft save never touches the public branding");

        (await editor.post("/api/v1/composer/publish", { base_revision: 1 })).assertStatus(201);

        assert.equal(await brandingRow("palette_accent"), "#c2410c");
        assert.equal(await brandingRow("font"), "kufi");
        assert.equal(await brandingRow("corners"), "sharp");
        assert.equal(await brandingRow("neutral"), "warm");
        assert.equal(Number(await brandingRow("logo_media_id")), Number(logo.id));
        assert.equal(await brandingRow("palette_background"), "oklch(98% 0.01 90)", "other palette keys stay untouched");

        const res = await client.get("/api/v1/storefront/tenant");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const branding = (res.body() as { data: { branding: TenantBranding } }).data.branding;
        assert.equal(branding.name, "مهر");
        assert.equal(branding.tagline, "زیبایی هر روز");
        assert.equal(branding.font, "kufi");
        assert.equal(branding.corners, "sharp");
        assert.equal(branding.neutral, "warm");
        assert.equal(branding.palette.accent, "#c2410c");
        assert.equal(branding.logoUrl, logo.url);
        assert.equal(await auditCount("composer.publish"), 1);
    });

    const refusals: Array<[string, (doc: DesignDocument, foreign: number) => void, string]> = [
        ["an unknown corner style", (doc) => ((doc.theme as { corners: string }).corners = "bevelled"), "theme_invalid"],
        ["an unknown neutral ramp", (doc) => ((doc.theme as { neutral: string }).neutral = "neon"), "theme_invalid"],
        ["a font outside the vetted list", (doc) => (doc.theme.fonts = "comic-sans"), "theme_invalid"],
        ["an unknown preset", (doc) => (doc.theme.preset = "rainbow"), "theme_invalid"],
        ["a CSS-breaking colour", (doc) => (doc.theme.brand_color = "#fff;}html{display:none"), "theme_invalid"],
        ["a named colour", (doc) => (doc.theme.brand_color = "red"), "theme_invalid"],
        ["a short hex colour", (doc) => (doc.theme.brand_color = "#f00"), "theme_invalid"],
        ["another shop's favicon", (doc, foreign) => (doc.theme.identity.favicon = { media_id: foreign }), "media_not_found"],
        ["a missing logo", (doc) => (doc.theme.identity.logo = { media_id: 987_654_321 }), "media_not_found"],
        ["HTML in the shop name", (doc) => (doc.theme.identity.name = "<img src=x onerror=alert(1)>"), "text_html"],
    ];
    for (const [name, mutate, expected] of refusals) {
        test(`refuses ${name} (422 ${expected}) and keeps branding as it was`, async ({ client, assert }) => {
            const foreign = await createForeignImage();
            const editor = await editorFor(client);
            const { document } = await readyToWrite(editor);
            mutate(document, foreign);
            const res = await editor.put("/api/v1/composer/design", { base_revision: 0, document });
            res.assertStatus(422);
            assert.include(issueCodes(res.body()), expected);
        });
    }

    test("an editor without the permission cannot change the theme", async ({ client }) => {
        await createAdmin({ owner: true });
        const staff = await createAdmin({ grant: true });
        const editor = tab(client, await startSession(client, staff));
        const { document } = await readyToWrite(editor);
        await db.from("user_permissions").where("user_id", Number(staff.id)).delete();
        document.theme.corners = "round";
        const res = await editor.put("/api/v1/composer/design", { base_revision: 0, document });
        res.assertStatus(403);
    });
});

test.group("Admin branding PATCH (retired)", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await new SettingsService().clearCache();
    });

    test("answers 410 E_MOVED_TO_COMPOSER and writes nothing", async ({ client, assert }) => {
        const admin = await createAdmin({ owner: true });
        const res = await client
            .patch("/api/v1/admin/settings/branding")
            .withGuard("api")
            .loginAs(admin)
            .json({ name: "Bypass", palette: { accent: "oklch(64% 0.16 45)" } });
        res.assertStatus(410);
        res.assertAgainstApiSpec();
        assert.equal((res.body() as { errors: Array<{ code: string }> }).errors[0]!.code, "E_MOVED_TO_COMPOSER");
        assert.isNull(await brandingRow("palette_accent"));
        assert.notEqual(await brandingRow("name"), "Bypass");
        assert.equal(await auditCount("settings.branding.patch"), 0);
    });

    test("still requires a signed-in admin", async ({ client }) => {
        (await client.patch("/api/v1/admin/settings/branding").json({})).assertStatus(401);
    });
});
