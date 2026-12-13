import testUtils from "@adonisjs/core/services/test_utils";
import { test } from "@japa/runner";
import type { DesignDocument, Slide } from "@raayti/composer";

import {
    createOwner,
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

async function editorFor(client: Parameters<typeof startSession>[0]) {
    const owner = await createOwner({ name: "Mina" });
    return { owner, editor: tab(client, await startSession(client, owner)) };
}

test.group("Composer banners: slides in the design", (group) => {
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

    test("a slide pointing at another shop's image is refused", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const foreign = await createForeignImage();
        const { document, revision } = await readyToWrite(editor);
        const hero = homeMain(document)[0]!;
        hero.settings = {
            ...hero.settings,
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

    test("shoppers never get switched-off slides from the published design", async ({ client, assert }) => {
        const { editor } = await editorFor(client);
        const image = await createImage("live");
        const { document, revision } = await readyToWrite(editor);
        const hero = homeMain(document)[0]!;
        hero.settings = {
            ...hero.settings,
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
