import drive from "@adonisjs/drive/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { promises as fs } from "node:fs";
import { dirname } from "node:path";
import sharp from "sharp";

import Media from "#models/media";
import { legacyPathFor } from "#services/media_storage";
import env from "#start/env";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const MEDIA_BASE = env.get("MEDIA_PUBLIC_URL").replace(/\/+$/, "");
const LEGACY_DIR = `t${TEST_TENANT_ID}/2025/01`;

/** Write a legacy local upload (+ an old-style JPEG thumbnail) and its pre-migration media row. */
async function seedLegacy(stableId: string): Promise<{ row: Media; files: string[] }> {
    const original = legacyPathFor(`${LEGACY_DIR}/${stableId}.jpg`);
    const thumb = legacyPathFor(`${LEGACY_DIR}/${stableId}-thumbnail.jpg`);
    await fs.mkdir(dirname(original), { recursive: true });
    await sharp({ create: { width: 2600, height: 1300, channels: 3, background: { r: 200, g: 90, b: 20 } } })
        .jpeg({ quality: 95 })
        .toFile(original);
    await sharp(original).resize(150, 150).jpeg().toFile(thumb);

    const row = new Media();
    row.kind = "image";
    row.url = `http://localhost:3333/uploads/${LEGACY_DIR}/${stableId}.jpg`;
    row.mime = "image/jpeg";
    row.filename = "legacy.jpg";
    row.sizeBytes = (await fs.stat(original)).size;
    row.width = 2600;
    row.height = 1300;
    row.attributes = {
        variants: { thumbnail: { url: row.url.replace(".jpg", "-thumbnail.jpg"), width: 150, height: 150 } },
    };
    await row.save();
    return { row, files: [original, thumb] };
}

async function runMigration(args: string[]) {
    const ace = await import("@adonisjs/core/services/ace");
    return ace.default.exec("media:migrate-to-object-storage", [`--tenant=${TEST_TENANT_ID}`, ...args]);
}

test.group("media:migrate-to-object-storage", (group) => {
    group.each.setup(async () => {
        await db.rawQuery(`TRUNCATE TABLE "media" RESTART IDENTITY CASCADE`);
        return () => fs.rm(legacyPathFor(`t${TEST_TENANT_ID}/2025`), { recursive: true, force: true });
    });

    test("--dry-run measures but uploads and rewrites nothing", async ({ assert }) => {
        const { row, files } = await seedLegacy("aaaa1111");
        const command = await runMigration(["--dry-run"]);
        assert.equal(command.exitCode, 0);

        const after = await Media.findOrFail(row.id);
        assert.equal(after.url, row.url);
        assert.isFalse(await drive.use("media").exists(`tenants/${TEST_TENANT_ID}/media/2025/01/aaaa1111.webp`));
        for (const path of files) await fs.access(path);
    });

    test("migrates a legacy row to compressed WebP objects and keeps local files by default", async ({ assert }) => {
        const { row, files } = await seedLegacy("bbbb2222");
        const command = await runMigration([]);
        assert.equal(command.exitCode, 0);

        const after = await Media.findOrFail(row.id);
        const key = `tenants/${TEST_TENANT_ID}/media/2025/01/bbbb2222.webp`;
        assert.equal(after.url, `${MEDIA_BASE}/${key}`);
        assert.equal(after.mime, "image/webp");
        assert.equal(after.width, 2000);
        assert.equal(after.height, 1000);
        const variants = (after.attributes as { variants: Record<string, { url: string }> }).variants;
        assert.sameMembers(Object.keys(variants), ["thumbnail", "medium", "large"]);
        assert.equal(variants.thumbnail?.url, `${MEDIA_BASE}/tenants/${TEST_TENANT_ID}/media/2025/01/bbbb2222-thumbnail.webp`);

        const stored = Buffer.from(await drive.use("media").getBytes(key));
        assert.equal(Number(after.sizeBytes), stored.byteLength);
        assert.equal((await sharp(stored).metadata()).format, "webp");
        for (const path of files) await fs.access(path);

        /** Idempotent: a second run finds nothing left on `/uploads/`. */
        const again = await runMigration([]);
        assert.equal(again.exitCode, 0);
        assert.equal((await Media.findOrFail(row.id)).url, after.url);
    });

    test("--delete-local unlinks the migrated original and its legacy variants", async ({ assert }) => {
        const { files } = await seedLegacy("cccc3333");
        const command = await runMigration(["--delete-local"]);
        assert.equal(command.exitCode, 0);
        for (const path of files) await assert.rejects(() => fs.access(path));
    });

    test("rows whose local file is gone are skipped, not failed", async ({ assert }) => {
        const { row, files } = await seedLegacy("dddd4444");
        for (const path of files) await fs.unlink(path);
        const command = await runMigration([]);
        assert.equal(command.exitCode, 0);
        assert.equal((await Media.findOrFail(row.id)).url, row.url);
    });

    test("legacy svg is sanitized on the way into the bucket", async ({ assert }) => {
        const relative = `${LEGACY_DIR}/eeee5555.svg`;
        await fs.mkdir(dirname(legacyPathFor(relative)), { recursive: true });
        await fs.writeFile(
            legacyPathFor(relative),
            '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><rect width="3" height="3"/></svg>',
            "utf8",
        );
        const row = await seedLegacyFile(relative, "image/svg+xml");

        const command = await runMigration([]);
        assert.equal(command.exitCode, 0);

        const after = await Media.findOrFail(row.id);
        const key = `tenants/${TEST_TENANT_ID}/media/2025/01/eeee5555.svg`;
        assert.equal(after.url, `${MEDIA_BASE}/${key}`);
        assert.equal(after.mime, "image/svg+xml");
        const stored = Buffer.from(await drive.use("media").getBytes(key));
        assert.equal(Number(after.sizeBytes), stored.byteLength);
        assert.notMatch(stored.toString("utf8"), /script|onload|alert/);
        assert.include(stored.toString("utf8"), '<rect width="3" height="3"/>');
    });

    test("a legacy file that claims svg but is not svg fails and is never uploaded", async ({ assert }) => {
        const relative = `${LEGACY_DIR}/ffff6666.svg`;
        await fs.mkdir(dirname(legacyPathFor(relative)), { recursive: true });
        await fs.writeFile(legacyPathFor(relative), "<html><script>alert(1)</script></html>", "utf8");
        const row = await seedLegacyFile(relative, "image/svg+xml");

        const command = await runMigration([]);
        assert.equal(command.exitCode, 1);
        assert.equal((await Media.findOrFail(row.id)).url, row.url);
        assert.isFalse(await drive.use("media").exists(`tenants/${TEST_TENANT_ID}/media/2025/01/ffff6666.svg`));
        await fs.access(legacyPathFor(relative));
    });
});

/** Pre-migration row for an arbitrary legacy local file already written at `relative`. */
async function seedLegacyFile(relative: string, mime: string): Promise<Media> {
    const row = new Media();
    row.kind = "image";
    row.url = `http://localhost:3333/uploads/${relative}`;
    row.mime = mime;
    row.filename = relative.split("/").pop() ?? "legacy";
    row.sizeBytes = (await fs.stat(legacyPathFor(relative))).size;
    row.attributes = {};
    await row.save();
    return row;
}
