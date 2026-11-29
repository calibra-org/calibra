import drive from "@adonisjs/drive/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";
import { promises as fs } from "node:fs";
import sharp from "sharp";

import Customer from "#models/customer";
import Media from "#models/media";
import User from "#models/user";
import env from "#start/env";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

async function createAdmin(email = "admin@media.test") {
    const user = await User.create({ email, passwordHash: "Passw0rd1!", role: "admin", locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "Admin", lastName: "User", countryDefault: "IR" });
    return user;
}

async function createCustomerUser(email: string) {
    const user = await User.create({ email, passwordHash: "Passw0rd1!", role: "customer", locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "C", lastName: "U", countryDefault: "IR" });
    return user;
}

/** Public base the fake disk's objects are addressed under (`MEDIA_PUBLIC_URL` in `.env.test`). */
const MEDIA_BASE = env.get("MEDIA_PUBLIC_URL").replace(/\/+$/, "");

/** Object key behind a public media URL. */
function keyOf(url: string): string {
    return url.slice(MEDIA_BASE.length + 1);
}

async function truncateMedia() {
    await db.rawQuery(`TRUNCATE TABLE "media" RESTART IDENTITY CASCADE`);
    await db.rawQuery(`TRUNCATE TABLE "users" RESTART IDENTITY CASCADE`);
}

async function seedRow(
    overrides: Partial<{
        kind: "image" | "file";
        url: string;
        mime: string;
        filename: string;
        title: string;
        alt: string;
        sizeBytes: number;
        createdAt: DateTime;
    }> = {},
): Promise<Media> {
    const row = new Media();
    row.kind = overrides.kind ?? "image";
    row.url = overrides.url ?? "https://example.com/seed.jpg";
    row.mime = overrides.mime ?? "image/jpeg";
    row.filename = overrides.filename ?? "seed.jpg";
    row.title = overrides.title ?? null;
    row.alt = overrides.alt ?? null;
    row.sizeBytes = overrides.sizeBytes ?? 1234;
    row.width = 600;
    row.height = 600;
    row.attributes = {};
    await row.save();
    if (overrides.createdAt !== undefined) {
        await db.from("media").where("id", Number(row.id)).update({ created_at: overrides.createdAt.toISO() });
    }
    return row;
}

test.group("/api/v1/admin/media", (group) => {
    group.each.setup(async () => {
        await truncateMedia();
    });

    test("unauthenticated GET returns 401", async ({ client }) => {
        const response = await client.get("/api/v1/admin/media");
        response.assertStatus(401);
    });

    test("non-admin GET returns 403", async ({ client }) => {
        const customer = await createCustomerUser("nope@media.test");
        const response = await client.get("/api/v1/admin/media").withGuard("api").loginAs(customer);
        response.assertStatus(403);
    });

    test("admin lists media newest-first", async ({ client, assert }) => {
        const admin = await createAdmin();
        await seedRow({ url: "https://example.com/a.jpg", filename: "a.jpg" });
        const newer = await seedRow({ url: "https://example.com/b.jpg", filename: "b.jpg" });

        const response = await client.get("/api/v1/admin/media").withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: Array<{ id: number; filename: string }>; meta: { total: number } };
        assert.equal(body.data[0]?.id, newer.id);
        assert.equal(body.meta.total, 2);
    });

    test("filters by MIME type group", async ({ client, assert }) => {
        const admin = await createAdmin();
        await seedRow({ kind: "image", mime: "image/png", filename: "shot.png" });
        await seedRow({ kind: "file", mime: "application/pdf", filename: "doc.pdf" });
        await seedRow({ kind: "file", mime: "audio/mpeg", filename: "song.mp3" });

        const images = await client.get("/api/v1/admin/media").qs({ type: "image" }).withGuard("api").loginAs(admin);
        images.assertStatus(200);
        images.assertAgainstApiSpec();
        const imageBody = images.body() as { data: Array<{ mime: string }> };
        assert.equal(imageBody.data.length, 1);
        assert.equal(imageBody.data[0]?.mime, "image/png");

        const docs = await client.get("/api/v1/admin/media").qs({ type: "document" }).withGuard("api").loginAs(admin);
        docs.assertStatus(200);
        const docsBody = docs.body() as { data: Array<{ mime: string }> };
        assert.equal(docsBody.data.length, 1);
        assert.equal(docsBody.data[0]?.mime, "application/pdf");
    });

    test("filters by month bucket", async ({ client, assert }) => {
        const admin = await createAdmin();
        await seedRow({ createdAt: DateTime.utc(2026, 4, 15), filename: "april.jpg" });
        await seedRow({ createdAt: DateTime.utc(2026, 5, 20), filename: "may.jpg" });
        await seedRow({ createdAt: DateTime.utc(2026, 5, 1), filename: "may-other.jpg" });

        const response = await client.get("/api/v1/admin/media").qs({ month: "2026-05" }).withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: Array<{ filename: string }> };
        assert.equal(body.data.length, 2);
        const filenames = body.data.map((row) => row.filename).sort();
        assert.deepEqual(filenames, ["may-other.jpg", "may.jpg"]);
    });

    test("search matches filename, title, alt", async ({ client, assert }) => {
        const admin = await createAdmin();
        await seedRow({ filename: "winter.jpg", title: "Winter wonderland" });
        await seedRow({ filename: "summer.jpg", title: "Summer day", alt: "winter spirit in summer" });
        await seedRow({ filename: "spring.jpg", title: "Bloom" });

        const response = await client.get("/api/v1/admin/media").qs({ q: "winter" }).withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: Array<{ filename: string }> };
        assert.equal(body.data.length, 2);
    });

    test("months endpoint returns distinct YYYY-MM buckets", async ({ client, assert }) => {
        const admin = await createAdmin();
        await seedRow({ createdAt: DateTime.utc(2026, 5, 1), filename: "a.jpg" });
        await seedRow({ createdAt: DateTime.utc(2026, 5, 28), filename: "b.jpg" });
        await seedRow({ createdAt: DateTime.utc(2025, 12, 5), filename: "c.jpg" });

        const response = await client.get("/api/v1/admin/media/months").withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: string[] };
        assert.deepEqual(body.data, ["2026-05", "2025-12"]);
    });

    test("show returns one row", async ({ client, assert }) => {
        const admin = await createAdmin();
        const row = await seedRow({ filename: "one.jpg", title: "One" });

        const response = await client.get(`/api/v1/admin/media/${row.id}`).withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: { id: number; filename: string } };
        assert.equal(body.data.id, row.id);
        assert.equal(body.data.filename, "one.jpg");
    });

    test("show 404s for unknown id", async ({ client }) => {
        const admin = await createAdmin();
        const response = await client.get("/api/v1/admin/media/999999").withGuard("api").loginAs(admin);
        response.assertStatus(404);
        response.assertAgainstApiSpec();
    });

    test("patch updates editable fields", async ({ client, assert }) => {
        const admin = await createAdmin();
        const row = await seedRow({ filename: "before.jpg" });

        const response = await client
            .patch(`/api/v1/admin/media/${row.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ alt: "fresh alt", title: "Fresh title", caption: "  Hello  " });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: { alt: string; title: string; caption: string } };
        assert.equal(body.data.alt, "fresh alt");
        assert.equal(body.data.title, "Fresh title");
        assert.equal(body.data.caption, "Hello");
    });

    test("delete removes the row", async ({ client, assert }) => {
        const admin = await createAdmin();
        const row = await seedRow();

        const response = await client.delete(`/api/v1/admin/media/${row.id}`).withGuard("api").loginAs(admin);
        response.assertStatus(204);

        const remaining = await Media.find(row.id);
        assert.isNull(remaining);
    });

    test("upload stores file and returns row", async ({ client, assert }) => {
        const admin = await createAdmin();

        const tmpDir = await fs.mkdtemp("/tmp/media-upload-");
        const tmpFile = `${tmpDir}/hello.txt`;
        await fs.writeFile(tmpFile, "hello world\n", "utf8");

        const response = await client.post("/api/v1/admin/media").withGuard("api").loginAs(admin).file("file", tmpFile);

        response.assertStatus(201);
        response.assertAgainstApiSpec();
        const body = response.body() as {
            data: {
                id: number;
                filename: string;
                kind: string;
                url: string;
                uploaded_by_user_id: number | null;
                size_bytes: number | null;
            };
        };
        assert.equal(body.data.kind, "file");
        assert.equal(body.data.filename, "hello.txt");
        assert.isAbove(body.data.size_bytes ?? 0, 0);
        assert.equal(body.data.uploaded_by_user_id, Number(admin.id));
        /** Served from the bucket's public base, under the tenant's own key namespace — never `/uploads/`. */
        assert.match(
            body.data.url,
            new RegExp(`^${MEDIA_BASE}/tenants/${TEST_TENANT_ID}/media/\\d{4}/\\d{2}/[a-f0-9]{32}\\.txt$`),
        );
        const key = keyOf(body.data.url);
        assert.isTrue(await drive.use("media").exists(key));
        assert.equal(await drive.use("media").get(key), "hello world\n");

        await fs.rm(tmpDir, { recursive: true, force: true });

        const persisted = await Media.find(body.data.id);
        assert.isNotNull(persisted);
    });

    test("image upload generates variants and records real dimensions", async ({ client, assert }) => {
        const admin = await createAdmin();
        const tmpDir = await fs.mkdtemp("/tmp/media-img-");
        const tmpFile = `${tmpDir}/photo.png`;
        await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 200, g: 30, b: 30 } } })
            .png()
            .toFile(tmpFile);

        const response = await client.post("/api/v1/admin/media").withGuard("api").loginAs(admin).file("file", tmpFile);
        response.assertStatus(201);
        response.assertAgainstApiSpec();
        const body = response.body() as {
            data: {
                kind: string;
                url: string;
                mime: string | null;
                width: number | null;
                height: number | null;
                variants: Record<string, { url: string; width: number; height: number }> | null;
            };
        };
        assert.equal(body.data.kind, "image");
        assert.equal(body.data.width, 800);
        assert.equal(body.data.height, 600);
        assert.isNotNull(body.data.variants);
        assert.equal(body.data.variants?.thumbnail?.width, 150);
        assert.equal(body.data.variants?.thumbnail?.height, 150);
        assert.isDefined(body.data.variants?.medium);
        assert.isDefined(body.data.variants?.large);
        assert.match(body.data.variants?.thumbnail?.url ?? "", /-thumbnail\.webp$/);
        assert.match(body.data.url, /\/tenants\/\d+\/media\/.+\.webp$/);
        assert.equal(body.data.mime, "image/webp");

        /** Original + all three variants landed in the bucket as real WebP. */
        const media = drive.use("media");
        for (const url of [body.data.url, ...Object.values(body.data.variants ?? {}).map((v) => v.url)]) {
            const meta = await sharp(Buffer.from(await media.getBytes(keyOf(url)))).metadata();
            assert.equal(meta.format, "webp");
        }

        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    test("svg upload is stored without variants", async ({ client, assert }) => {
        const admin = await createAdmin();
        const tmpDir = await fs.mkdtemp("/tmp/media-svg-");
        const tmpFile = `${tmpDir}/icon.svg`;
        await fs.writeFile(
            tmpFile,
            '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
            "utf8",
        );

        const response = await client.post("/api/v1/admin/media").withGuard("api").loginAs(admin).file("file", tmpFile);
        response.assertStatus(201);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: { url: string; mime: string; variants: unknown; width: number | null } };
        assert.isNull(body.data.variants);
        assert.isNull(body.data.width);
        /** SVG is passed through byte-for-byte with its own type — never rasterised or re-encoded. */
        assert.match(body.data.url, /\.svg$/);
        assert.equal(body.data.mime, "image/svg+xml");
        assert.include(await drive.use("media").get(keyOf(body.data.url)), "<svg");

        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    test("oversized photo is auto-rotated, capped at 2000px and stripped of EXIF", async ({ client, assert }) => {
        const admin = await createAdmin();
        const tmpDir = await fs.mkdtemp("/tmp/media-big-");
        const tmpFile = `${tmpDir}/camera.jpg`;
        /** A landscape 3000×1500 sensor frame tagged "rotate 90° CW" — displays as 1500×3000 portrait. */
        await sharp({ create: { width: 3000, height: 1500, channels: 3, background: { r: 10, g: 120, b: 200 } } })
            .jpeg({ quality: 95 })
            .withMetadata({ orientation: 6, exif: { IFD0: { Make: "CalibraCam", Model: "Leaky GPS" } } })
            .toFile(tmpFile);

        const response = await client.post("/api/v1/admin/media").withGuard("api").loginAs(admin).file("file", tmpFile);
        response.assertStatus(201);
        response.assertAgainstApiSpec();
        const body = response.body() as {
            data: { url: string; width: number; height: number; size_bytes: number; filename: string };
        };
        assert.equal(body.data.width, 1000);
        assert.equal(body.data.height, 2000);
        assert.equal(body.data.filename, "camera.jpg");

        const stored = Buffer.from(await drive.use("media").getBytes(keyOf(body.data.url)));
        assert.equal(body.data.size_bytes, stored.byteLength);
        const meta = await sharp(stored).metadata();
        assert.equal(meta.format, "webp");
        assert.equal(meta.width, 1000);
        assert.equal(meta.height, 2000);
        assert.isUndefined(meta.exif);
        assert.isUndefined(meta.orientation);

        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    test("undecodable image still lands in the bucket as-is, without variants", async ({ client, assert }) => {
        const admin = await createAdmin();
        const tmpDir = await fs.mkdtemp("/tmp/media-bad-");
        const tmpFile = `${tmpDir}/broken.png`;
        await fs.writeFile(tmpFile, "definitely not a png", "utf8");

        const response = await client
            .post("/api/v1/admin/media")
            .withGuard("api")
            .loginAs(admin)
            .file("file", tmpFile, { contentType: "image/png" });
        response.assertStatus(201);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: { url: string; mime: string; width: number | null; variants: unknown } };
        assert.isNull(body.data.width);
        assert.isNull(body.data.variants);
        assert.equal(body.data.mime, "image/png");
        assert.match(body.data.url, /\.png$/);
        assert.equal(await drive.use("media").get(keyOf(body.data.url)), "definitely not a png");

        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    test("delete removes the original and every variant object", async ({ client, assert }) => {
        const admin = await createAdmin();
        const tmpDir = await fs.mkdtemp("/tmp/media-del-");
        const tmpFile = `${tmpDir}/doomed.png`;
        await sharp({ create: { width: 400, height: 400, channels: 3, background: { r: 1, g: 2, b: 3 } } })
            .png()
            .toFile(tmpFile);
        const upload = await client.post("/api/v1/admin/media").withGuard("api").loginAs(admin).file("file", tmpFile);
        upload.assertStatus(201);
        const created = upload.body() as { data: { id: number; url: string; variants: Record<string, { url: string }> } };
        const keys = [created.data.url, ...Object.values(created.data.variants).map((v) => v.url)].map(keyOf);
        assert.lengthOf(keys, 4);
        for (const key of keys) assert.isTrue(await drive.use("media").exists(key));

        const response = await client.delete(`/api/v1/admin/media/${created.data.id}`).withGuard("api").loginAs(admin);
        response.assertStatus(204);
        for (const key of keys) assert.isFalse(await drive.use("media").exists(key));

        await fs.rm(tmpDir, { recursive: true, force: true });
    });
});

test.group("/uploads/* legacy media route", () => {
    test("redirects a migrated legacy raster URL to its WebP bucket object", async ({ client, assert }) => {
        const response = await client.get(`/uploads/t${TEST_TENANT_ID}/2026/05/0123abcd-thumbnail.jpg`).redirects(0);
        response.assertStatus(301);
        assert.equal(
            response.header("location"),
            `${MEDIA_BASE}/tenants/${TEST_TENANT_ID}/media/2026/05/0123abcd-thumbnail.webp`,
        );
    });

    test("redirects a non-raster legacy URL keeping its extension", async ({ client, assert }) => {
        const response = await client.get(`/uploads/t${TEST_TENANT_ID}/2026/05/0123abcd.svg`).redirects(0);
        response.assertStatus(301);
        assert.equal(response.header("location"), `${MEDIA_BASE}/tenants/${TEST_TENANT_ID}/media/2026/05/0123abcd.svg`);
    });

    test("404s a path without a tenant segment that is not on disk", async ({ client }) => {
        const response = await client.get("/uploads/2026/05/nothing.jpg").redirects(0);
        response.assertStatus(404);
    });
});
