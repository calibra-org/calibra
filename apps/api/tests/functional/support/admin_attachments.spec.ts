import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import { test } from "@japa/runner";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

import { createMember } from "#tests/helpers/members";

/**
 * Support attachments (`docs/support.md` §5): a pending upload belongs to its uploader, a ticket
 * claims it, and the download follows the ticket's visibility; SVG and unknown types are refused.
 */

const BASE = "/api/v1/admin/support";
const BODY = "تصویر خطای صفحه پرداخت را پیوست کردم، لطفاً بررسی کنید.";

const dataOf = <T>(body: unknown) => (body as { data: T }).data;
const codeOf = (body: unknown) => (body as { errors: Array<{ code: string }> }).errors[0]?.code;

async function tmpFile(name: string, bytes: Buffer): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "support-upload-"));
    const file = path.join(dir, name);
    await fs.writeFile(file, bytes);
    return file;
}

async function png(): Promise<string> {
    const bytes = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#cc3355" } })
        .png()
        .toBuffer();
    return tmpFile("screen.png", bytes);
}

test.group("Admin support attachments", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
    });

    test("upload, claim on a ticket, download with the ticket's visibility", async ({ client, assert }) => {
        const author = await createMember({ role: "staff" });
        const other = await createMember({ role: "staff" });
        const upload = await client
            .post(`${BASE}/attachments`)
            .loginAs(author)
            .file("file", await png());
        upload.assertStatus(201);
        upload.assertAgainstApiSpec();
        const attachment = dataOf<{ id: number; mime: string; download_path: string }>(upload.body());
        assert.equal(attachment.mime, "image/png");

        (await client.get(`${BASE}/attachments/${attachment.id}`).loginAs(other)).assertStatus(404);
        const mine = await client.get(`${BASE}/attachments/${attachment.id}`).loginAs(author);
        mine.assertStatus(200);
        assert.equal(mine.header("x-content-type-options"), "nosniff");

        const stolen = await client
            .post(`${BASE}/tickets`)
            .loginAs(other)
            .json({ body: BODY, attachment_ids: [attachment.id] });
        stolen.assertStatus(422);
        assert.equal(codeOf(stolen.body()), "E_SUPPORT_ATTACHMENT_LIMIT");

        const created = await client
            .post(`${BASE}/tickets`)
            .loginAs(author)
            .json({ body: BODY, attachment_ids: [attachment.id], shared_with_shop: false });
        created.assertStatus(201);
        const ticket = dataOf<{ id: number; messages: Array<{ attachments: Array<{ id: number }> }> }>(created.body());
        assert.deepEqual(
            ticket.messages[0]!.attachments.map((a) => a.id),
            [attachment.id],
        );
        (await client.get(`${BASE}/attachments/${attachment.id}`).loginAs(author)).assertStatus(200);
        (await client.get(`${BASE}/attachments/${attachment.id}`).loginAs(other)).assertStatus(404);
        const owner = await createMember({ role: "owner" });
        (await client.get(`${BASE}/attachments/${attachment.id}`).loginAs(owner)).assertStatus(200);
    });

    test("SVG is refused", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        const svg = await tmpFile(
            "x.svg",
            Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
        );
        const res = await client.post(`${BASE}/attachments`).loginAs(staff).file("file", svg);
        res.assertStatus(422);
        assert.equal(codeOf(res.body()), "E_SUPPORT_ATTACHMENT_TYPE");
    });
});
