import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";

import { ensureOperatorPhoto, setOperatorPhotoFetcher } from "#services/dev_demo_shop/operator_photo";

const EMAIL = "photo-spec@raayti.test";

async function operator(): Promise<number> {
    const admin = db.connection("postgres_admin");
    await admin.from("platform_users").where("email", EMAIL).delete();
    const [row] = (await admin
        .table("platform_users")
        .insert({ email: EMAIL, name: "سارا رحیمی", password_hash: "x", role: "staff" })
        .returning("id")) as Array<{ id: number }>;
    return Number(row!.id);
}

/** The demo operator's headshot: fetched once into the demo cache, stored as an avatar, never re-fetched. */
test.group("Demo operator photo", (group) => {
    let cache = "";
    const previousCache = process.env.DEMO_CACHE_DIR;
    group.each.setup(async () => {
        cache = join(tmpdir(), `demo-cache-${randomBytes(6).toString("hex")}`);
        process.env.DEMO_CACHE_DIR = cache;
        return async () => {
            setOperatorPhotoFetcher(null);
            process.env.DEMO_CACHE_DIR = previousCache;
            await fs.rm(cache, { recursive: true, force: true });
            await db.connection("postgres_admin").from("platform_users").where("email", EMAIL).delete();
        };
    });

    test("downloads once, stores renditions, and keeps the photo on a re-run", async ({ assert }) => {
        const id = await operator();
        let calls = 0;
        const jpeg = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#c9b8a8" } })
            .jpeg()
            .toBuffer();
        setOperatorPhotoFetcher(async () => {
            calls += 1;
            return jpeg;
        });
        assert.equal(await ensureOperatorPhoto(id), "set");
        const row = await db.connection("postgres_admin").from("platform_users").where("id", id).first();
        assert.match(row.avatar.variants.thumbnail.url, new RegExp(`operators/${id}/avatar/`));
        assert.equal(await ensureOperatorPhoto(id), "kept");
        assert.equal(calls, 1);
    });

    test("a failed download leaves the operator without a photo", async ({ assert }) => {
        const id = await operator();
        setOperatorPhotoFetcher(async () => null);
        const logs: string[] = [];
        assert.equal(await ensureOperatorPhoto(id, (message) => logs.push(message)), "skipped");
        const row = await db.connection("postgres_admin").from("platform_users").where("id", id).first();
        assert.isNull(row.avatar);
        assert.lengthOf(logs, 1);
    });
});
