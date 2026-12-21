import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import { test } from "@japa/runner";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

import { createMember } from "#tests/helpers/members";
import { operatorToken } from "#tests/helpers/platform";

/**
 * Support attachments (`docs/support.md` §5): a pending upload belongs to its uploader, a ticket
 * claims it, and the download follows the ticket's visibility; SVG and unknown types are refused. A
 * file on an operator's internal note is never the shop's (not downloadable, and never used to drop a
 * public copy of the same bytes).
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

    test("an internal note's file is never served to the shop, nor swallows a public copy", async ({ client, assert }) => {
        const ops = await operatorToken(client);
        const owner = await createMember({ role: "owner" });
        const created = await client.post(`${BASE}/tickets`).loginAs(owner).json({ body: BODY });
        created.assertStatus(201);
        const ticketId = Number(created.body().data.id);
        const consoleUpload = async () => {
            const res = await client
                .post("/api/v1/platform/support/attachments")
                .bearerToken(ops)
                .field("ticket_id", String(ticketId))
                .file("file", await png());
            res.assertStatus(201);
            return Number(res.body().data.id);
        };
        const send = async (visibility: "public" | "internal", attachmentId: number) => {
            const detail = await client.get(`/api/v1/platform/support/tickets/${ticketId}`).bearerToken(ops);
            const res = await client
                .post(`/api/v1/platform/support/tickets/${ticketId}/messages`)
                .bearerToken(ops)
                .json({
                    body: visibility === "public" ? "تصویر را ببینید." : "لاگ داخلی درگاه.",
                    visibility,
                    attachment_ids: [attachmentId],
                    last_seen_message_id: detail.body().data.latest_public_message_id,
                });
            res.assertStatus(201);
        };

        const internalId = await consoleUpload();
        await send("internal", internalId);
        (await client.get(`${BASE}/attachments/${internalId}`).loginAs(owner)).assertStatus(404);
        (await client.get(`/api/v1/platform/support/attachments/${internalId}`).bearerToken(ops)).assertStatus(200);

        const publicId = await consoleUpload();
        await send("public", publicId);
        const thread = await client.get(`${BASE}/tickets/${ticketId}`).loginAs(owner);
        const shared = dataOf<{ messages: Array<{ attachments: Array<{ id: number }> }> }>(thread.body())
            .messages.flatMap((m) => m.attachments)
            .map((a) => a.id);
        assert.deepEqual(shared, [publicId]);
        (await client.get(`${BASE}/attachments/${publicId}`).loginAs(owner)).assertStatus(200);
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
