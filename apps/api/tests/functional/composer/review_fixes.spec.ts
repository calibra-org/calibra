import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { canonicalJson } from "@calibra/composer";
import { test } from "@japa/runner";
import { createHash, randomUUID } from "node:crypto";

import User from "#models/user";
import { createAdmin, createImage, homeMain, readyToWrite, startSession, tab, useTemplate } from "#tests/helpers/composer";

/**
 * Regression tests for the Composer security review (integration/composer): built-in object
 * property names as section types, control characters in links, editor sessions that outlived an
 * admin sign-out or password change, limiter keys a caller could rotate, and restores that skipped
 * re-validation.
 */
function issueCodes(body: unknown): string[] {
    const errors = (body as { errors?: Array<{ issues?: Array<{ code: string }> }> }).errors ?? [];
    return errors.flatMap((error) => (error.issues ?? []).map((issue) => issue.code));
}

async function ownerEditor(client: Parameters<typeof startSession>[0]) {
    const owner = await createAdmin({ owner: true, name: "Mina" });
    const session = await startSession(client, owner);
    return { owner, session, editor: tab(client, session) };
}

test.group("Composer review fixes: validation", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
    });

    for (const type of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
        test(`the section type ${type} is a 422, never a 500`, async ({ client, assert }) => {
            const { editor } = await ownerEditor(client);
            const { document } = await readyToWrite(editor);
            homeMain(document).push({ id: "x_proto1", type, v: 1, settings: {} });
            const res = await editor.put("/api/v1/composer/design", { base_revision: 0, document });
            res.assertStatus(422);
            assert.include(issueCodes(res.body()), "unknown_section_type");
        });
    }

    for (const link of ["/\u0000x", "/a\u0007b", "/a‮b", "http://user:pass@evil.com"]) {
        test(`the slide link ${JSON.stringify(link)} is a 422`, async ({ client, assert }) => {
            const { editor } = await ownerEditor(client);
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

    test("a restore re-validates the old version (a deleted image is a 422, nothing is published)", async ({
        client,
        assert,
    }) => {
        const { editor } = await ownerEditor(client);
        const { document } = await readyToWrite(editor);
        (await editor.post("/api/v1/composer/publish", { base_revision: 0 })).assertStatus(201);
        const design = await db.from("storefront_designs").firstOrFail();
        homeMain(document)[0]!.settings = {
            source: null,
            slides: [{ id: "sl_gone01", image: { media_id: 987_654 }, link: "/deals", alt: { fa: "بنر" } }],
        };
        const [row] = (await db
            .table("storefront_design_versions")
            .insert({
                tenant_id: design.tenant_id,
                template_key: "bazaar",
                number: 99,
                document: JSON.stringify(document),
                document_hash: createHash("sha256").update(canonicalJson(document)).digest("hex"),
                source: "publish",
            })
            .returning("id")) as Array<{ id: number }>;
        const before = await db.from("storefront_design_versions").count("* as total");
        const res = await editor.post(`/api/v1/composer/versions/${row!.id}/restore`, { base_revision: 0 });
        res.assertStatus(422);
        assert.include(issueCodes(res.body()), "media_not_found");
        const after = await db.from("storefront_design_versions").count("* as total");
        assert.equal(Number(after[0]!.total), Number(before[0]!.total));
    });
});

test.group("Composer review fixes: session revocation", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
    });

    test("signing out of the admin ends the admin's editor sessions", async ({ client, assert }) => {
        const { owner, editor } = await ownerEditor(client);
        (await editor.get("/api/v1/composer/session")).assertStatus(200);
        const token = await User.accessTokens.create(owner);
        const logout = await client.post("/api/v1/auth/logout").header("Authorization", `Bearer ${token.value!.release()}`);
        logout.assertStatus(200);
        (await editor.get("/api/v1/composer/session")).assertStatus(401);
        const row = await db.from("composer_sessions").firstOrFail();
        assert.equal(row.revoked_reason, "logout");
    });

    test("changing the password (signing out other devices) ends editor sessions", async ({ client, assert }) => {
        const { owner, editor } = await ownerEditor(client);
        const res = await client
            .post("/api/v1/admin/profile/password")
            .withGuard("api")
            .loginAs(owner)
            .json({ current_password: "Passw0rd1!", password: "N3wPassword!", password_confirmation: "N3wPassword!" });
        res.assertStatus(200);
        (await editor.get("/api/v1/composer/session")).assertStatus(401);
        const row = await db.from("composer_sessions").firstOrFail();
        assert.equal(row.revoked_reason, "password");
    });
});

test.group("Composer review fixes: rate limits", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
    });

    test("rotating the tab id does not get past the heartbeat limit", async ({ client }) => {
        const { session } = await ownerEditor(client);
        for (let i = 0; i < 12; i += 1) {
            const res = await tab(client, session, randomUUID()).post("/api/v1/composer/lock/heartbeat");
            if (res.status() === 429) throw new Error(`throttled too early at ${i}`);
        }
        (await tab(client, session, randomUUID()).post("/api/v1/composer/lock/heartbeat")).assertStatus(429);
    });

    test("media uploads have their own budget of 30 a minute per session", async ({ client }) => {
        const { editor } = await ownerEditor(client);
        for (let i = 0; i < 30; i += 1) {
            const res = await editor.post("/api/v1/composer/media");
            if (res.status() === 429) throw new Error(`throttled too early at ${i}`);
        }
        (await editor.post("/api/v1/composer/media")).assertStatus(429);
    });
});
