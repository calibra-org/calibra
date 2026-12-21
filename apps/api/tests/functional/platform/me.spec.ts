import { test } from "@japa/runner";
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";

import { admin, operatorToken } from "#tests/helpers/platform";

/** A square PNG written to a temp file (the multipart upload reads it from disk). */
async function photo(): Promise<string> {
    const path = join(tmpdir(), `operator-${randomBytes(6).toString("hex")}.png`);
    await sharp({ create: { width: 300, height: 300, channels: 3, background: { r: 120, g: 90, b: 200 } } })
        .png()
        .toFile(path);
    return path;
}

/**
 * Console → the operator's own profile (`/api/v1/platform/me`): the photo shops see beside the
 * operator's name on support tickets.
 */
test.group("Platform operator profile", (group) => {
    group.each.setup(async () => {
        await admin().from("platform_users").where("email", "ops@raayti.dev").update({ avatar: null });
    });

    test("profile and photo routes reject an anonymous request (401)", async ({ client }) => {
        (await client.get("/api/v1/platform/me")).assertStatus(401);
        (await client.delete("/api/v1/platform/me/avatar")).assertStatus(401);
        (await client.put("/api/v1/platform/me/avatar").file("avatar", await photo())).assertStatus(401);
    });

    test("a shop staff token is refused on the console profile (401)", async ({ client }) => {
        const res = await client.get("/api/v1/platform/me").header("Authorization", "Bearer act_not-a-platform-token");
        res.assertStatus(401);
    });

    test("shows the operator without a photo", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client.get("/api/v1/platform/me").header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.email, "ops@raayti.dev");
        assert.isNull(res.body().data.avatar);
    });

    test("uploads a photo as WebP renditions, replaces it, then removes it", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const put = await client
            .put("/api/v1/platform/me/avatar")
            .header("Authorization", `Bearer ${pat}`)
            .file("avatar", await photo());
        put.assertStatus(200);
        put.assertAgainstApiSpec();
        const first = put.body().data.avatar;
        assert.match(first.small, /operators\/\d+\/avatar\/[0-9a-f]+-thumbnail\.webp$/);
        assert.match(first.large, /-large\.webp$/);

        const operators = await client.get("/api/v1/platform/support/operators").header("Authorization", `Bearer ${pat}`);
        operators.assertStatus(200);
        const me = operators.body().data.find((row: { name: string }) => row.name === "Ops");
        assert.equal(me.avatar_url, first.small);

        const again = await client
            .put("/api/v1/platform/me/avatar")
            .header("Authorization", `Bearer ${pat}`)
            .file("avatar", await photo());
        again.assertStatus(200);
        assert.notEqual(again.body().data.avatar.small, first.small, "a new upload gets new keys");

        const removed = await client.delete("/api/v1/platform/me/avatar").header("Authorization", `Bearer ${pat}`);
        removed.assertStatus(200);
        removed.assertAgainstApiSpec();
        assert.isNull(removed.body().data.avatar);
    });

    test("refuses a file that is not a JPEG, PNG or WebP image (422)", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const path = join(tmpdir(), `operator-${randomBytes(6).toString("hex")}.png`);
        await fs.writeFile(path, "not an image");
        const res = await client.put("/api/v1/platform/me/avatar").header("Authorization", `Bearer ${pat}`).file("avatar", path);
        res.assertStatus(422);
        assert.equal(res.body().errors[0].field, "avatar");
    });
});
