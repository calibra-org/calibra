import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { DesignDocument, Slide } from "@calibra/composer";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import Banner from "#models/banner";
import BannerTranslation from "#models/banner_translation";
import type Media from "#models/media";
import UserPermission from "#models/user_permission";
import {
    createAdmin,
    createForeignImage,
    createImage,
    dropOtherTenant,
    ensureOtherTenant,
    homeMain,
    readyToWrite,
    startSession,
    tab,
    useTemplate,
} from "#tests/helpers/composer";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

interface LegacyBody {
    data: { placements: Record<string, Slide[]>; refs: { media: Record<string, { url: string }> } };
}

async function makeBanner(
    image: Media,
    fields: Partial<{
        placement: string;
        position: number;
        isActive: boolean;
        startsAt: DateTime | null;
        endsAt: DateTime | null;
        link: string | null;
        mobile: Media | null;
    }> = {},
    copy: Array<{ locale: string; alt: string; title?: string | null; ctaLabel?: string | null }> = [
        { locale: "fa", alt: "بنر" },
    ],
): Promise<Banner> {
    const banner = await Banner.create({
        placement: fields.placement ?? "home_hero",
        position: fields.position ?? 0,
        isActive: fields.isActive ?? true,
        desktopMediaId: image.id,
        mobileMediaId: fields.mobile?.id ?? null,
        linkUrl: fields.link === undefined ? "/deals" : fields.link,
        startsAt: fields.startsAt ?? null,
        endsAt: fields.endsAt ?? null,
    });
    for (const row of copy) {
        await BannerTranslation.create({
            bannerId: banner.id,
            locale: row.locale,
            alt: row.alt,
            title: row.title ?? null,
            subtitle: null,
            ctaLabel: row.ctaLabel ?? null,
        });
    }
    return banner;
}

async function editorFor(client: Parameters<typeof startSession>[0]) {
    const owner = await createAdmin({ owner: true, name: "Mina" });
    return { owner, editor: tab(client, await startSession(client, owner)) };
}

test.group("Composer banners: legacy adoption + slides in the design", (group) => {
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

    test("requires an editor session", async ({ client }) => {
        (await client.get("/api/v1/composer/legacy-slides")).assertStatus(401);
    });

    test("converts every placement's adoptable banners in order, with copy, window and artwork", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const desk = await createImage("desk");
        const mob = await createImage("mob");
        const start = DateTime.utc().plus({ days: 3 }).startOf("second");
        await makeBanner(desk, { position: 1, startsAt: start, mobile: mob }, [
            { locale: "fa", alt: "پاییز", title: "حراج پاییز", ctaLabel: "خرید" },
            { locale: "en", alt: "Autumn", title: "Autumn sale" },
        ]);
        await makeBanner(desk, { position: 0, link: "https://example.com/x" });
        await makeBanner(desk, { position: 2, isActive: false });
        await makeBanner(desk, { position: 3, endsAt: DateTime.utc().minus({ days: 1 }) });
        await makeBanner(desk, { placement: "home_promo" });

        const res = await editor.get("/api/v1/composer/legacy-slides");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.header("cache-control"), "no-store");
        const { placements, refs } = (res.body() as LegacyBody).data;

        const hero = placements.home_hero!;
        assert.lengthOf(hero, 3, "the ended banner is left behind");
        assert.equal(hero[0]!.link, "https://example.com/x");
        assert.equal(hero[1]!.alt.fa, "پاییز");
        assert.equal(hero[1]!.alt.en, "Autumn");
        assert.deepEqual(hero[1]!.title, { fa: "حراج پاییز", en: "Autumn sale" });
        assert.deepEqual(hero[1]!.cta, { fa: "خرید" });
        assert.equal(hero[1]!.starts_at, start.toUTC().toISO());
        assert.deepEqual(hero[1]!.mobile_image, { media_id: Number(mob.id) });
        assert.isFalse(hero[2]!.active, "switched-off banners adopt as active: false");
        assert.notProperty(hero[0]!, "active");
        assert.lengthOf(placements.home_promo!, 1);
        assert.deepEqual(placements.home_duo_1, []);
        assert.equal(refs.media[String(desk.id)]!.url, desk.url);
        assert.lengthOf(new Set(hero.map((slide) => slide.id)), 3);
    });

    test("an adopted placement passes the design validator as is, and the save is audited", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const desk = await createImage("desk");
        await makeBanner(desk, { link: "/category/phones" }, [{ locale: "en", alt: "Only English" }]);
        await makeBanner(desk, { position: 1, link: null }, []);
        const legacy = ((await editor.get("/api/v1/composer/legacy-slides")).body() as LegacyBody).data;
        assert.equal(legacy.placements.home_hero![0]!.alt.fa, "Only English", "missing fa alt borrows the en text");
        assert.isAbove(legacy.placements.home_hero![1]!.alt.fa.length, 0, "no copy at all falls back to the shop name");

        const { document, revision } = await readyToWrite(editor);
        const hero = homeMain(document)[0]!;
        hero.settings = { ...hero.settings, source: null, slides: legacy.placements.home_hero };
        const saved = await editor.put("/api/v1/composer/design", { base_revision: revision, document });
        saved.assertStatus(200);
        saved.assertAgainstApiSpec();
        const stored = (saved.body() as { data: { document: DesignDocument } }).data.document;
        assert.lengthOf(homeMain(stored)[0]!.settings.slides as Slide[], 2);
        assert.isNull(homeMain(stored)[0]!.settings.source);
        const audits = await db.from("admin_audit_log").where("action", "composer.draft.save").count("* as total");
        assert.equal(Number(audits[0]!.total), 1);
    });

    test("adoption writes nothing: the legacy banners and the published shop are untouched", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const desk = await createImage("desk");
        await makeBanner(desk);
        await editor.get("/api/v1/composer/legacy-slides");
        const designs = await db.from("storefront_designs").count("* as total");
        assert.equal(Number(designs[0]!.total), 0);
        const banners = await Banner.query().count("* as total");
        assert.equal(Number(banners[0]!.$extras.total), 1);
    });

    test("a slide pointing at another shop's image is refused", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const foreign = await createForeignImage();
        const { document, revision } = await readyToWrite(editor);
        const hero = homeMain(document)[0]!;
        hero.settings = {
            ...hero.settings,
            source: null,
            slides: [{ id: "sl_foreign", image: { media_id: foreign }, link: null, alt: { fa: "x" } }],
        };
        const res = await editor.put("/api/v1/composer/design", { base_revision: revision, document });
        res.assertStatus(422);
        const issues = (res.body() as { errors: Array<{ issues?: Array<{ code: string }> }> }).errors[0]!.issues ?? [];
        assert.include(
            issues.map((issue) => issue.code),
            "media_not_found",
        );
    });

    test("slide text and links are checked on the server: HTML, javascript: links, inverted windows", async ({
        client,
        assert,
    }) => {
        const { editor } = await editorFor(client);
        const image = await createImage("ok");
        const { document, revision } = await readyToWrite(editor);
        const hero = homeMain(document)[0]!;
        const base = { image: { media_id: Number(image.id) }, alt: { fa: "بنر" } };
        hero.settings = {
            ...hero.settings,
            source: null,
            slides: [
                { ...base, id: "sl_html11", link: null, title: { fa: "<script>x</script>" } },
                { ...base, id: "sl_link11", link: "javascript:alert(1)" },
                { ...base, id: "sl_wind11", link: null, starts_at: "2027-01-02T00:00:00Z", ends_at: "2027-01-01T00:00:00Z" },
            ],
        };
        const res = await editor.put("/api/v1/composer/design", { base_revision: revision, document });
        res.assertStatus(422);
        const codes = ((res.body() as { errors: Array<{ issues?: Array<{ code: string }> }> }).errors[0]!.issues ?? []).map(
            (issue) => issue.code,
        );
        assert.includeMembers(codes, ["text_html", "link_invalid", "schedule_invalid"]);
    });

    test("an editor whose permission was revoked cannot read the legacy banners", async ({ client }) => {
        const staff = await createAdmin({ grant: true });
        const editor = tab(client, await startSession(client, staff));
        (await editor.get("/api/v1/composer/legacy-slides")).assertStatus(200);
        await UserPermission.query().where("user_id", String(staff.id)).where("tenant_id", TEST_TENANT_ID).delete();
        (await editor.get("/api/v1/composer/legacy-slides")).assertStatus(403);
    });

    test("another shop's banners never appear", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const foreignMedia = await createForeignImage();
        await db.connection("postgres_admin").table("banners").insert({
            tenant_id: 100_093,
            placement: "home_hero",
            position: 0,
            is_active: true,
            desktop_media_id: foreignMedia,
            created_at: DateTime.utc().toSQL(),
            updated_at: DateTime.utc().toSQL(),
        });
        const res = await editor.get("/api/v1/composer/legacy-slides");
        res.assertStatus(200);
        assert.deepEqual((res.body() as LegacyBody).data.placements.home_hero, []);
        await db.connection("postgres_admin").from("banners").where("tenant_id", 100_093).delete();
    });

    test("shoppers never get switched-off slides from the published design", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const image = await createImage("live");
        const { document, revision } = await readyToWrite(editor);
        const hero = homeMain(document)[0]!;
        hero.settings = {
            ...hero.settings,
            source: null,
            slides: [
                { id: "sl_onnnn1", image: { media_id: Number(image.id) }, link: null, alt: { fa: "روشن" } },
                { id: "sl_offff1", image: { media_id: Number(image.id) }, link: null, alt: { fa: "خاموش" }, active: false },
            ],
        };
        const saved = await editor.put("/api/v1/composer/design", { base_revision: revision, document });
        saved.assertStatus(200);
        const next = (saved.body() as { data: { revision: number } }).data.revision;
        (await editor.post("/api/v1/composer/publish", { base_revision: next })).assertStatus(201);

        const shop = await client.get("/api/v1/storefront/design?template=bazaar");
        shop.assertStatus(200);
        shop.assertAgainstApiSpec();
        const published = (shop.body() as { data: { document: DesignDocument } }).data.document;
        const slides = homeMain(published)[0]!.settings.slides as Slide[];
        assert.deepEqual(
            slides.map((slide) => slide.id),
            ["sl_onnnn1"],
        );
    });
});
