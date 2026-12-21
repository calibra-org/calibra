import drive from "@adonisjs/drive/services/main";
import { test } from "@japa/runner";
import { createHash } from "node:crypto";
import sharp from "sharp";

import { SupportRuleException } from "#exceptions/domain_exceptions";
import {
    attachmentHeaders,
    attachmentKey,
    cleanFilename,
    deleteAttachmentObject,
    moveToTicket,
    openAttachment,
    PNG_KEEP_MAX_BYTES,
    prepareAttachment,
    putAttachment,
    sniffAttachment,
    SUPPORT_DISK,
    tenantOfKey,
} from "#services/support/attachment_storage";
import { SUPPORT_LIMITS } from "#services/support/ticket_rules";

/**
 * Private support-attachment storage (`docs/support.md` §5): byte sniffing, the image pipeline,
 * private keys and the streaming headers, against the faked `support` disk (`tests/bootstrap.ts`).
 */

async function png(width = 40, height = 20): Promise<Buffer> {
    return sharp({ create: { width, height, channels: 3, background: { r: 10, g: 120, b: 200 } } })
        .png()
        .withMetadata({ exif: { IFD0: { Copyright: "secret-gps" } } })
        .toBuffer();
}

async function jpeg(width = 3000, height = 1000): Promise<Buffer> {
    return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 20, b: 20 } } })
        .jpeg()
        .withMetadata({ exif: { IFD0: { Copyright: "secret-gps" } } })
        .toBuffer();
}

async function readAll(stream: NodeJS.ReadableStream): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
    return Buffer.concat(chunks);
}

function refusedCode(error: unknown): string | undefined {
    return error instanceof SupportRuleException ? (error as unknown as { code: string }).code : undefined;
}

test.group("Support attachments | sniffing", () => {
    test("binary types come from magic numbers, not names or claims", async ({ assert }) => {
        assert.equal(sniffAttachment(await png(), "shot.jpg", "image/jpeg"), "image/png");
        assert.equal(sniffAttachment(await jpeg(10, 10), "x", null), "image/jpeg");
        assert.equal(sniffAttachment(Buffer.from("GIF89a\x01\x00\x01\x00", "latin1"), "a.gif"), "image/gif");
        assert.equal(sniffAttachment(Buffer.from("RIFF\x00\x00\x00\x00WEBPVP8 ", "latin1"), "a.webp"), "image/webp");
        assert.equal(sniffAttachment(Buffer.from("%PDF-1.7\n"), "invoice.pdf"), "application/pdf");
    });

    test("SVG is refused however it arrives", ({ assert }) => {
        const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
        assert.isNull(sniffAttachment(svg, "a.svg"));
        assert.isNull(sniffAttachment(svg, "a.txt"));
        assert.isNull(sniffAttachment(svg, "a.png", "image/png"));
        assert.isNull(sniffAttachment(Buffer.from("plain"), "a.txt", "image/svg+xml"));
    });

    test("text needs UTF-8, no NUL and an allowed extension", ({ assert }) => {
        assert.equal(sniffAttachment(Buffer.from("خطا در پرداخت\n"), "error.log"), "text/plain");
        assert.equal(sniffAttachment(Buffer.from("a,b\n1,2\n"), "orders.csv"), "text/csv");
        assert.equal(sniffAttachment(Buffer.from("just text"), "notes"), "text/plain");
        assert.isNull(sniffAttachment(Buffer.from("alert(1)"), "x.js"));
        assert.isNull(sniffAttachment(Buffer.from("<html></html>"), "x.html"));
        assert.isNull(sniffAttachment(Buffer.from([0x61, 0x00, 0x62]), "a.txt"));
        assert.isNull(sniffAttachment(Buffer.from([0xc3, 0x28]), "a.txt"));
        assert.isNull(sniffAttachment(Buffer.from(""), "a.txt"));
        assert.isNull(sniffAttachment(Buffer.from("MZ\x90\x00", "latin1"), "setup.exe"));
    });

    test("JSON and HAR must parse; a HAR needs a log object", ({ assert }) => {
        assert.equal(sniffAttachment(Buffer.from('{"a":1}'), "data.json"), "application/json");
        assert.isNull(sniffAttachment(Buffer.from("{nope"), "data.json"));
        assert.equal(sniffAttachment(Buffer.from('\uFEFF{"log":{"entries":[]}}'), "session.har"), "application/har+json");
        assert.isNull(sniffAttachment(Buffer.from('{"entries":[]}'), "session.har"));
    });
});

test.group("Support attachments | pipeline", () => {
    test("a PNG screenshot up to 5 MB stays PNG, losslessly, without metadata", async ({ assert }) => {
        const prepared = await prepareAttachment({ bytes: await png(), filename: "تصویر صفحه.png" });
        assert.equal(prepared.mime, "image/png");
        assert.equal(prepared.filename, "تصویر صفحه.png");
        assert.equal(prepared.width, 40);
        assert.equal(prepared.height, 20);
        const meta = await sharp(prepared.bytes).metadata();
        assert.isUndefined(meta.exif);
        assert.equal(prepared.sha256, createHash("sha256").update(prepared.bytes).digest("hex"));
        assert.equal(prepared.size, prepared.bytes.length);
        assert.isAbove(PNG_KEEP_MAX_BYTES, 0);
    });

    test("other rasters are re-encoded to WebP, capped at 2000 px, metadata stripped", async ({ assert }) => {
        const prepared = await prepareAttachment({ bytes: await jpeg(), filename: "photo.JPG" });
        assert.equal(prepared.mime, "image/webp");
        assert.equal(prepared.filename, "photo.webp");
        assert.equal(prepared.width, 2000);
        assert.isAtMost(prepared.height!, 2000);
        assert.isUndefined((await sharp(prepared.bytes).metadata()).exif);
    });

    test("PDF and text are stored byte for byte", async ({ assert }) => {
        const pdf = Buffer.from("%PDF-1.4\n%%EOF\n");
        const prepared = await prepareAttachment({ bytes: pdf, filename: "../../etc/فاکتور.pdf" });
        assert.equal(prepared.mime, "application/pdf");
        assert.equal(prepared.filename, "فاکتور.pdf");
        assert.isTrue(prepared.bytes.equals(pdf));
    });

    test("refuses oversized and disallowed files with stable codes", async ({ assert }) => {
        const big = Buffer.alloc(SUPPORT_LIMITS.attachmentMaxBytes + 1, 0x61);
        await assert.rejects(async () => {
            try {
                await prepareAttachment({ bytes: big, filename: "big.txt" });
            } catch (error) {
                assert.equal(refusedCode(error), "E_SUPPORT_ATTACHMENT_SIZE");
                throw error;
            }
        });
        await assert.rejects(async () => {
            try {
                await prepareAttachment({ bytes: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), filename: "x.svg" });
            } catch (error) {
                assert.equal(refusedCode(error), "E_SUPPORT_ATTACHMENT_TYPE");
                throw error;
            }
        });
    });

    test("cleanFilename strips paths, controls and bidi overrides and caps the length", ({ assert }) => {
        assert.equal(cleanFilename("C:\\Users\\me\\report.csv"), "report.csv");
        assert.equal(cleanFilename("evil\u202Egpj.exe"), "evilgpj.exe");
        assert.equal(cleanFilename("  "), "attachment");
        assert.equal(cleanFilename(".hidden"), "hidden");
        const long = cleanFilename(`${"ب".repeat(300)}.pdf`);
        assert.equal([...long].length, 120);
        assert.isTrue(long.endsWith(".pdf"));
    });
});

test.group("Support attachments | private storage", () => {
    test("keys are tenant- and ticket-scoped", ({ assert }) => {
        const pending = attachmentKey(7, null, "0f0e0d0c-0b0a-4908-8706-050403020100");
        assert.equal(pending, "support/tenants/7/tickets/pending/0f0e0d0c-0b0a-4908-8706-050403020100");
        assert.equal(tenantOfKey(pending), "7");
        assert.equal(tenantOfKey(attachmentKey(7, 12)), "7");
        assert.isNull(tenantOfKey("tenants/7/media/x.webp"));
        assert.isNull(tenantOfKey("support/tenants/7/tickets/../x"));
    });

    test("writes privately, moves under the ticket, streams back and deletes", async ({ assert }) => {
        const prepared = await prepareAttachment({ bytes: Buffer.from("line 1\nline 2\n"), filename: "app.log" });
        const pending = attachmentKey(42, null);
        await putAttachment(pending, prepared);
        const disk = drive.use(SUPPORT_DISK);
        assert.isTrue(await disk.exists(pending));

        const moved = await moveToTicket(pending, 42, 9001);
        assert.match(moved, /^support\/tenants\/42\/tickets\/9001\/[0-9a-f-]{36}$/);
        assert.isFalse(await disk.exists(pending));

        const body = await readAll(await openAttachment(moved));
        assert.equal(body.toString("utf8"), "line 1\nline 2\n");

        await deleteAttachmentObject(moved);
        assert.isFalse(await disk.exists(moved));
    });

    test("download headers never let an upload run", ({ assert }) => {
        const text = attachmentHeaders({ filename: 'گزارش "خطا".log', mime: "text/plain", size: 12 });
        assert.equal(text["Content-Type"], "text/plain; charset=utf-8");
        assert.match(text["Content-Disposition"]!, /^attachment; filename="_+ __+_.log"; filename\*=UTF-8''/);
        assert.equal(text["X-Content-Type-Options"], "nosniff");
        assert.include(text["Content-Security-Policy"]!, "sandbox");
        assert.equal(text["Cache-Control"], "private, no-store");
        assert.match(attachmentHeaders({ filename: "a.png", mime: "image/png", size: 1 })["Content-Disposition"]!, /^inline;/);
        assert.match(
            attachmentHeaders({ filename: "a.pdf", mime: "application/pdf", size: 1 })["Content-Disposition"]!,
            /^attachment;/,
        );
        assert.equal(
            attachmentHeaders({ filename: "a.har", mime: "application/har+json", size: 1 })["Content-Type"],
            "text/plain; charset=utf-8",
        );
    });
});
