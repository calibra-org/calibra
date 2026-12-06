import drive from "@adonisjs/drive/services/main";
import { test } from "@japa/runner";
import { promises as fs } from "node:fs";
import sharp from "sharp";

import AdminAuditLog from "#models/admin_audit_log";
import User from "#models/user";
import env from "#start/env";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { makeUser } from "#tests/helpers/members";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const URL = "/api/v1/admin/profile/avatar";
const PASSWORD = "Passw0rd1!";
const AVATARS_PREFIX = `tenants/${TEST_TENANT_ID}/media/avatars`;
const MEDIA_BASE = env.get("MEDIA_PUBLIC_URL").replace(/\/+$/, "");

interface AvatarBody {
    data: { avatar: { small: string; medium: string; large: string } | null };
}

async function createAdmin(email = "owner@avatar.test") {
    return makeUser({ email, passwordHash: PASSWORD, role: "owner", locale: "fa" });
}

function keyOf(url: string): string {
    return url.slice(MEDIA_BASE.length + 1);
}

/** Every avatar object key currently in the (fake) media bucket under `prefix`. */
async function listKeys(prefix = AVATARS_PREFIX): Promise<string[]> {
    try {
        const listing = await drive.use("media").listAll(prefix, { recursive: true });
        return Array.from(listing.objects)
            .filter((entry) => entry.isFile)
            .map((entry) => (entry as { key: string }).key);
    } catch {
        return [];
    }
}

/** Write a test image into a fresh temp dir; returns its path. */
async function tempImage(name: string, build: (path: string) => Promise<unknown>): Promise<string> {
    const dir = await fs.mkdtemp("/tmp/avatar-");
    const path = `${dir}/${name}`;
    await build(path);
    return path;
}

function photo(width = 800, height = 600, format: "png" | "jpeg" | "webp" = "png") {
    return tempImage(`photo.${format === "jpeg" ? "jpg" : format}`, (path) =>
        sharp({ create: { width, height, channels: 3, background: { r: 40, g: 120, b: 200 } } })
            [format]()
            .toFile(path),
    );
}

test.group("/api/v1/admin/profile/avatar", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        try {
            await drive.use("media").deleteAll(AVATARS_PREFIX);
        } catch {
            /** Nothing stored yet. */
        }
    });

    test("POST requires authentication", async ({ client }) => {
        const res = await client.post(URL).file("avatar", await photo());
        res.assertStatus(401);
    });

    test("POST is forbidden for shoppers", async ({ client }) => {
        const shopper = await makeUser({ email: "shopper@avatar.test", passwordHash: PASSWORD, role: "customer" });
        const res = await client
            .post(URL)
            .withGuard("api")
            .loginAs(shopper)
            .file("avatar", await photo());
        res.assertStatus(403);
    });

    test("POST stores 64 / 128 / 256 square WebP renditions and audits", async ({ client, assert }) => {
        const admin = await createAdmin();
        const res = await client
            .post(URL)
            .withGuard("api")
            .loginAs(admin)
            .file("avatar", await photo(800, 600));
        res.assertStatus(200);
        res.assertAgainstApiSpec();

        const avatar = (res.body() as AvatarBody).data.avatar;
        assert.isNotNull(avatar);
        const expected: Array<[string, number]> = [
            [avatar!.small, 64],
            [avatar!.medium, 128],
            [avatar!.large, 256],
        ];
        for (const [url, size] of expected) {
            assert.match(keyOf(url), new RegExp(`^${AVATARS_PREFIX}/${admin.id}/[0-9a-f]{32}-\\w+\\.webp$`));
            const meta = await sharp(Buffer.from(await drive.use("media").getBytes(keyOf(url)))).metadata();
            assert.equal(meta.format, "webp");
            assert.equal(meta.width, size);
            assert.equal(meta.height, size);
        }
        assert.lengthOf(await listKeys(), 3);

        const show = await client.get("/api/v1/admin/profile").withGuard("api").loginAs(admin);
        assert.deepEqual((show.body() as AvatarBody).data.avatar, avatar);

        const audit = await AdminAuditLog.query().where("action", "admin.profile.avatar_added").first();
        assert.isNotNull(audit);
    });

    test("POST strips EXIF and GPS metadata", async ({ client, assert }) => {
        const admin = await createAdmin();
        const path = await tempImage("camera.jpg", (out) =>
            sharp({ create: { width: 400, height: 400, channels: 3, background: "#888" } })
                .jpeg()
                .withExif({ IFD0: { Copyright: "secret", Artist: "Someone" }, IFD3: { GPSLatitudeRef: "N" } })
                .toFile(out),
        );
        assert.isDefined((await sharp(path).metadata()).exif);

        const res = await client.post(URL).withGuard("api").loginAs(admin).file("avatar", path);
        res.assertStatus(200);
        const avatar = (res.body() as AvatarBody).data.avatar!;
        for (const url of [avatar.small, avatar.medium, avatar.large]) {
            const meta = await sharp(Buffer.from(await drive.use("media").getBytes(keyOf(url)))).metadata();
            assert.isUndefined(meta.exif);
            assert.isUndefined(meta.xmp);
        }
    });

    test("POST accepts JPEG and WebP", async ({ client, assert }) => {
        const admin = await createAdmin();
        for (const format of ["jpeg", "webp"] as const) {
            const res = await client
                .post(URL)
                .withGuard("api")
                .loginAs(admin)
                .file("avatar", await photo(300, 500, format));
            res.assertStatus(200);
            assert.isNotNull((res.body() as AvatarBody).data.avatar);
        }
    });

    test("POST replacing a photo deletes the previous objects", async ({ client, assert }) => {
        const admin = await createAdmin();
        const first = await client
            .post(URL)
            .withGuard("api")
            .loginAs(admin)
            .file("avatar", await photo());
        first.assertStatus(200);
        const oldAvatar = (first.body() as AvatarBody).data.avatar!;

        const second = await client
            .post(URL)
            .withGuard("api")
            .loginAs(admin)
            .file("avatar", await photo(500, 500, "jpeg"));
        second.assertStatus(200);
        second.assertAgainstApiSpec();
        const newAvatar = (second.body() as AvatarBody).data.avatar!;
        assert.notEqual(newAvatar.large, oldAvatar.large);

        const keys = await listKeys();
        assert.sameMembers(keys, [newAvatar.small, newAvatar.medium, newAvatar.large].map(keyOf));
        for (const url of [oldAvatar.small, oldAvatar.medium, oldAvatar.large]) {
            assert.isFalse(await drive.use("media").exists(keyOf(url)));
        }
        const audit = await AdminAuditLog.query().where("action", "admin.profile.avatar_replaced").first();
        assert.isNotNull(audit);
    });

    test("POST without a file is a 422", async ({ client, assert }) => {
        const admin = await createAdmin();
        const res = await client.post(URL).withGuard("api").loginAs(admin);
        res.assertStatus(422);
        assert.equal(res.body().errors[0].field, "avatar");
    });

    test("POST rejects a GIF by extension", async ({ client, assert }) => {
        const admin = await createAdmin();
        const path = await tempImage("anim.gif", (out) =>
            sharp({ create: { width: 64, height: 64, channels: 3, background: "#f00" } })
                .gif()
                .toFile(out),
        );
        const res = await client.post(URL).withGuard("api").loginAs(admin).file("avatar", path);
        res.assertStatus(422);
        assert.equal(res.body().errors[0].field, "avatar");
        assert.equal(res.body().errors[0].rule, "profile.avatar.invalid");
        assert.lengthOf(await listKeys(), 0);
    });

    test("POST rejects non-image bytes and SVG renamed to .png", async ({ client, assert }) => {
        const admin = await createAdmin();
        const text = await tempImage("notes.png", (out) => fs.writeFile(out, "hello world\n", "utf8"));
        const svg = await tempImage("icon.png", (out) =>
            fs.writeFile(
                out,
                '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
            ),
        );
        for (const path of [text, svg]) {
            const res = await client.post(URL).withGuard("api").loginAs(admin).file("avatar", path);
            res.assertStatus(422);
            assert.equal(res.body().errors[0].rule, "profile.avatar.invalid");
        }
        assert.lengthOf(await listKeys(), 0);
        const refreshed = await User.findOrFail(admin.id);
        assert.isNull(refreshed.avatar);
    });

    test("POST rejects a file over 5 MB", async ({ client, assert }) => {
        const admin = await createAdmin();
        const path = await tempImage("huge.jpg", (out) => fs.writeFile(out, Buffer.alloc(5 * 1024 * 1024 + 1024, 1)));
        const res = await client.post(URL).withGuard("api").loginAs(admin).file("avatar", path);
        res.assertStatus(422);
        assert.equal(res.body().errors[0].rule, "profile.avatar.too_large");
        assert.lengthOf(await listKeys(), 0);
    });

    test("DELETE removes the photo, its objects, and audits", async ({ client, assert }) => {
        const admin = await createAdmin();
        const uploaded = await client
            .post(URL)
            .withGuard("api")
            .loginAs(admin)
            .file("avatar", await photo());
        uploaded.assertStatus(200);

        const res = await client.delete(URL).withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isNull((res.body() as AvatarBody).data.avatar);
        assert.lengthOf(await listKeys(), 0);
        assert.lengthOf(await AdminAuditLog.query().where("action", "admin.profile.avatar_removed"), 1);
    });

    test("DELETE without a photo is a no-op without an audit row", async ({ client, assert }) => {
        const admin = await createAdmin();
        const res = await client.delete(URL).withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isNull((res.body() as AvatarBody).data.avatar);
        assert.lengthOf(await AdminAuditLog.query().where("action", "admin.profile.avatar_removed"), 0);
    });

    test("one owner's upload and removal never touch another owner's photo", async ({ client, assert }) => {
        const first = await createAdmin("first@avatar.test");
        const second = await createAdmin("second@avatar.test");

        const upload = await client
            .post(URL)
            .withGuard("api")
            .loginAs(first)
            .file("avatar", await photo());
        upload.assertStatus(200);
        const firstAvatar = (upload.body() as AvatarBody).data.avatar!;
        assert.isTrue(keyOf(firstAvatar.large).startsWith(`${AVATARS_PREFIX}/${first.id}/`));

        const secondProfile = await client.get("/api/v1/admin/profile").withGuard("api").loginAs(second);
        assert.isNull((secondProfile.body() as AvatarBody).data.avatar);

        const secondUpload = await client
            .post(URL)
            .withGuard("api")
            .loginAs(second)
            .file("avatar", await photo(200, 200));
        secondUpload.assertStatus(200);
        const removed = await client.delete(URL).withGuard("api").loginAs(second);
        removed.assertStatus(200);

        assert.sameMembers(await listKeys(), [firstAvatar.small, firstAvatar.medium, firstAvatar.large].map(keyOf));
        const firstAgain = await client.get("/api/v1/admin/profile").withGuard("api").loginAs(first);
        assert.deepEqual((firstAgain.body() as AvatarBody).data.avatar, firstAvatar);
    });
});
