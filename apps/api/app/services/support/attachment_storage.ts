import type { HttpContext } from "@adonisjs/core/http";
import drive from "@adonisjs/drive/services/main";
import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import type { Readable } from "node:stream";
import sharp from "sharp";

import { SUPPORT_BUCKET_UNSET } from "#config/drive";
import { MAX_ORIGINAL_EDGE, processMedia } from "#services/media_storage";
import {
    type AttachmentMime,
    attachmentTooLarge,
    attachmentTypeRefused,
    SUPPORT_LIMITS,
    supportStorageUnavailable,
} from "#services/support/ticket_rules";
import { isSvgPayload } from "#services/svg_sanitizer";
import env from "#start/env";

/**
 * Private storage for support-ticket attachments (`docs/support.md` §5 "Attachments", owner
 * decision §7.5): the `support` Drive disk (`config/drive.ts`, `SUPPORT_S3_*`), a bucket with NO
 * public access. Objects are only ever read back by {@link openAttachment} and streamed through the
 * authenticated admin / console controllers; there is no public URL.
 *
 * Keys: `support/tenants/{tenantId}/tickets/{ticketId | "pending"}/{uuid}`. An upload made before
 * its ticket exists lives under `pending/` and is moved under the ticket when the message is sent
 * ({@link moveToTicket}); the prune job removes pending uploads older than a day.
 *
 * Pipeline ({@link prepareAttachment}): the type is decided by the bytes (magic numbers), never by
 * the client's MIME claim. SVG (claimed or sniffed) is always refused. Raster images are re-encoded
 * with the media pipeline (EXIF rotated, metadata stripped, ≤ 2000 px, WebP); a PNG up to 5 MB is
 * re-encoded losslessly as PNG at its own size instead, so screenshot text stays crisp. GIF and PDF
 * are stored as uploaded. Text (txt / log / csv / json / HAR) must be valid UTF-8 without NUL bytes.
 * Every object is written `private` with `Content-Disposition: attachment`; the streaming headers
 * add `nosniff` and a sandbox CSP, so nothing a member uploads can run on an API origin.
 */

/** The Drive disk holding support attachments. */
export const SUPPORT_DISK = "support";

/** PNG screenshots up to this size keep PNG (lossless) instead of WebP. */
export const PNG_KEEP_MAX_BYTES = 5 * 1024 * 1024;

/** Text-like extensions accepted when the bytes are plain UTF-8. */
const TEXT_EXTENSIONS: Record<string, AttachmentMime> = {
    "": "text/plain",
    txt: "text/plain",
    log: "text/plain",
    csv: "text/csv",
    json: "application/json",
    har: "application/har+json",
};

/** Whether the private bucket is configured (`SUPPORT_S3_BUCKET` set). Tests fake the disk instead. */
export function isSupportStorageConfigured(): boolean {
    const bucket = env.get("SUPPORT_S3_BUCKET");
    return typeof bucket === "string" && bucket.length > 0 && bucket !== SUPPORT_BUCKET_UNSET;
}

/** 503 unless the bucket is configured. */
export function assertSupportStorage(ctx: HttpContext | null): void {
    if (!isSupportStorageConfigured()) throw supportStorageUnavailable(ctx);
}

/** The object key of an attachment. `ticketId` null = a pending upload. */
export function attachmentKey(
    tenantId: bigint | number | string,
    ticketId: bigint | number | string | null,
    id: string = randomUUID(),
): string {
    return `support/tenants/${tenantId}/tickets/${ticketId ?? "pending"}/${id}`;
}

/** The tenant a key belongs to, or `null` when it is not a support key. */
export function tenantOfKey(key: string): string | null {
    return /^support\/tenants\/([0-9]+)\/tickets\/(?:[0-9]+|pending)\/[0-9a-f-]{36}$/.exec(key)?.[1] ?? null;
}

/** Lower-case extension without the dot (`""` when none). */
function extensionOf(filename: string): string {
    const match = /\.([A-Za-z0-9]{1,10})$/.exec(filename);
    return match ? match[1]!.toLowerCase() : "";
}

/**
 * A display filename safe to store and to send back: no path, no control or bidi-override
 * characters, at most 120 characters (the extension kept). Persian names stay Persian.
 */
export function cleanFilename(input: string | null | undefined, fallback = "attachment"): string {
    const base = (input ?? "").split(/[\\/]/).pop() ?? "";
    const cleaned = base
        // oxlint-disable-next-line no-control-regex -- stripping control and bidi-override characters from a filename is the point
        .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^\.+/, "");
    if (cleaned.length === 0) return fallback;
    const chars = [...cleaned];
    if (chars.length <= 120) return cleaned;
    const ext = extensionOf(cleaned);
    const keep = 120 - (ext ? ext.length + 1 : 0);
    return `${chars.slice(0, keep).join("")}${ext ? `.${ext}` : ""}`;
}

function startsWith(bytes: Buffer, signature: number[], offset = 0): boolean {
    if (bytes.length < offset + signature.length) return false;
    return signature.every((byte, i) => bytes[offset + i] === byte);
}

/** Whether `bytes` decode as UTF-8 text with no NUL bytes (checks the first 1 MB). */
function isUtf8Text(bytes: Buffer): boolean {
    const head = bytes.subarray(0, 1024 * 1024);
    if (head.includes(0)) return false;
    try {
        new TextDecoder("utf-8", { fatal: true }).decode(head.length < bytes.length ? trimPartialUtf8(head) : head);
        return true;
    } catch {
        return false;
    }
}

/** Drops a multi-byte sequence the 1 MB cut may have split. */
function trimPartialUtf8(bytes: Buffer): Buffer {
    let end = bytes.length;
    let back = 0;
    while (back < 3 && end - back - 1 >= 0 && (bytes[end - back - 1]! & 0xc0) === 0x80) back += 1;
    const lead = bytes[end - back - 1];
    if (lead !== undefined && lead >= 0xc0) end = end - back - 1;
    return bytes.subarray(0, end);
}

/**
 * The attachment type the bytes really are, or `null` when they are not an allowed type. Pure:
 * magic numbers for binaries, strict UTF-8 plus the extension for text (`.json` / `.har` must
 * parse as JSON; a HAR needs a `log` object). SVG is never allowed, whatever it claims.
 */
export function sniffAttachment(bytes: Buffer, filename: string, claimedMime: string | null = null): AttachmentMime | null {
    const ext = extensionOf(filename);
    if (isSvgPayload(bytes, claimedMime, ext || null)) return null;
    if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
    if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
    if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38]) && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61)
        return "image/gif";
    if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
    if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
    if (bytes.length === 0 || !isUtf8Text(bytes)) return null;
    const textMime = TEXT_EXTENSIONS[ext];
    if (!textMime) return null;
    if (textMime === "application/json" || textMime === "application/har+json") {
        let parsed: unknown;
        try {
            parsed = JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, ""));
        } catch {
            return null;
        }
        if (textMime === "application/har+json") {
            const log = (parsed as { log?: unknown } | null)?.log;
            return log !== null && typeof log === "object" ? textMime : null;
        }
    }
    return textMime;
}

/** An attachment ready to be written: final bytes, type and metadata. */
export interface PreparedAttachment {
    bytes: Buffer;
    mime: string;
    filename: string;
    size: number;
    sha256: string;
    width: number | null;
    height: number | null;
}

/** The display filename with its extension matched to the stored type (a re-encoded `.jpg` becomes `.webp`). */
function filenameFor(filename: string, mime: string): string {
    const wanted: Record<string, string> = { "image/webp": "webp", "image/png": "png" };
    const ext = wanted[mime];
    if (!ext) return filename;
    const current = extensionOf(filename);
    if (current === ext) return filename;
    const stem = current ? filename.slice(0, -(current.length + 1)) : filename;
    return `${stem || "image"}.${ext}`;
}

/**
 * Runs an upload through the pipeline (see the module doc). Throws `E_SUPPORT_ATTACHMENT_SIZE`
 * (413) over {@link SUPPORT_LIMITS.attachmentMaxBytes} and `E_SUPPORT_ATTACHMENT_TYPE` (422) for
 * anything not on the allowlist.
 */
export async function prepareAttachment(
    input: { bytes: Buffer; filename: string | null | undefined; claimedMime?: string | null },
    ctx: HttpContext | null = null,
): Promise<PreparedAttachment> {
    if (input.bytes.length > SUPPORT_LIMITS.attachmentMaxBytes) throw attachmentTooLarge(ctx);
    const filename = cleanFilename(input.filename);
    const detected = sniffAttachment(input.bytes, filename, input.claimedMime ?? null);
    if (!detected) throw attachmentTypeRefused(ctx, input.claimedMime ?? null);

    let bytes = input.bytes;
    let mime: string = detected;
    let width: number | null = null;
    let height: number | null = null;

    if (detected === "image/png" && input.bytes.length <= PNG_KEEP_MAX_BYTES) {
        try {
            const out = await sharp(input.bytes).rotate().png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
            bytes = out.data;
            width = out.info.width;
            height = out.info.height;
        } catch {
            throw attachmentTypeRefused(ctx, detected);
        }
    } else if (detected === "image/png" || detected === "image/jpeg" || detected === "image/webp") {
        const processed = await processMedia(input.bytes, detected, []);
        if (!processed.transcoded) throw attachmentTypeRefused(ctx, detected);
        bytes = processed.original.bytes;
        mime = processed.original.mime ?? "image/webp";
        width = processed.original.width;
        height = processed.original.height;
    } else if (detected === "image/gif") {
        try {
            const meta = await sharp(input.bytes).metadata();
            width = meta.width ?? null;
            height = meta.pageHeight ?? meta.height ?? null;
        } catch {
            throw attachmentTypeRefused(ctx, detected);
        }
    }

    return {
        bytes,
        mime,
        filename: filenameFor(filename, mime),
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        width,
        height,
    };
}

/** Reads a multipart upload's bytes after checking its size (so a 2 GB file is never buffered). */
export async function readUpload(
    file: { size: number; tmpPath?: string | null; clientName: string; headers?: Record<string, string> },
    ctx: HttpContext | null = null,
): Promise<{ bytes: Buffer; filename: string; claimedMime: string | null }> {
    if (file.size > SUPPORT_LIMITS.attachmentMaxBytes) throw attachmentTooLarge(ctx);
    if (!file.tmpPath) throw attachmentTypeRefused(ctx, null);
    const bytes = await fs.readFile(file.tmpPath);
    return { bytes, filename: file.clientName, claimedMime: file.headers?.["content-type"] ?? null };
}

/** Writes a prepared attachment under `key` (private, `attachment`, never cached publicly). */
export async function putAttachment(key: string, prepared: PreparedAttachment, ctx: HttpContext | null = null): Promise<void> {
    assertSupportStorage(ctx);
    await drive.use(SUPPORT_DISK).put(key, prepared.bytes, {
        contentType: prepared.mime,
        contentDisposition: "attachment",
        cacheControl: "private, no-store",
        visibility: "private",
    });
}

/** Moves a pending upload under its ticket; answers the new key. */
export async function moveToTicket(
    pendingKey: string,
    tenantId: bigint | number | string,
    ticketId: bigint | number | string,
    ctx: HttpContext | null = null,
): Promise<string> {
    assertSupportStorage(ctx);
    const id = pendingKey.split("/").pop()!;
    const target = attachmentKey(tenantId, ticketId, id);
    if (target === pendingKey) return pendingKey;
    await drive.use(SUPPORT_DISK).move(pendingKey, target);
    return target;
}

/** Deletes an object (missing objects are fine). */
export async function deleteAttachmentObject(key: string): Promise<void> {
    await drive.use(SUPPORT_DISK).delete(key);
}

/** The headers every attachment download carries. Images may render inline; nothing else does. */
export function attachmentHeaders(row: { filename: string; mime: string; size: number | bigint }): Record<string, string> {
    const inline = row.mime === "image/png" || row.mime === "image/jpeg" || row.mime === "image/webp" || row.mime === "image/gif";
    const ascii = row.filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
    const encoded = encodeURIComponent(row.filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    const textual = row.mime.startsWith("text/") || row.mime.endsWith("json");
    return {
        "Content-Type": textual ? `${row.mime === "text/csv" ? "text/csv" : "text/plain"}; charset=utf-8` : row.mime,
        "Content-Length": String(row.size),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encoded}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
        "Cache-Control": "private, no-store",
        "Cross-Origin-Resource-Policy": "same-origin",
    };
}

/** Opens an attachment for streaming. The caller has already authorized the row. */
export async function openAttachment(key: string, ctx: HttpContext | null = null): Promise<Readable> {
    assertSupportStorage(ctx);
    return drive.use(SUPPORT_DISK).getStream(key);
}

/**
 * Streams an authorized attachment row to the response with {@link attachmentHeaders}. Both the
 * admin and the console download routes call this; neither ever redirects to the bucket.
 */
export async function streamAttachment(
    ctx: HttpContext,
    row: { diskKey: string; filename: string; mime: string; size: number | bigint },
): Promise<void> {
    const stream = await openAttachment(row.diskKey, ctx);
    for (const [name, value] of Object.entries(attachmentHeaders(row))) ctx.response.header(name, value);
    ctx.response.stream(stream);
}

/** The longest edge images are kept at (re-exported for the UI's upload hints). */
export const ATTACHMENT_MAX_EDGE = MAX_ORIGINAL_EDGE;
