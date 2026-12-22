import type { HttpContext } from "@adonisjs/core/http";
import logger from "@adonisjs/core/services/logger";
import drive from "@adonisjs/drive/services/main";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";

import Media from "#models/media";
import { keyFromPublicUrl, MEDIA_DISK } from "#services/media_storage";
import type { PdfFile } from "#services/pdf/gotenberg_client";

/** The files a printed document carries beside its HTML: the bundled fonts and the shop's images. */

/** The bundled fonts, resolved from this module (the same layout in source and build). */
async function font(file: string): Promise<PdfFile> {
    const path = fileURLToPath(new URL(`../../../resources/fonts/vazirmatn/${file}`, import.meta.url));
    return { name: file, content: await readFile(path), mime: "font/ttf" };
}

let fonts: Promise<PdfFile[]> | null = null;

/** Regular and Bold, read once per process. A failed read is tried again next time. */
export function loadFonts(): Promise<PdfFile[]> {
    fonts ??= Promise.all([font("Vazirmatn-Regular.ttf"), font("Vazirmatn-Bold.ttf")]).catch((error: unknown) => {
        fonts = null;
        throw error;
    });
    return fonts;
}

/** Image types Chromium draws, by the stored object's extension. */
const IMAGE_MIME: Record<string, string> = {
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".avif": "image/avif",
};

/** An image that takes longer than this is left out rather than holding the render up. */
const IMAGE_TIMEOUT_MS = 5_000;

/**
 * An image of the shop's media library as a file of the document. `null` when it is unset, deleted or
 * unreadable: a missing stamp must not cost the customer the document.
 */
export async function imageFile(name: string, url: string | null): Promise<PdfFile | null> {
    const key = url === null ? null : keyFromPublicUrl(url);
    if (key === null) return null;
    const extension = extname(key).toLowerCase();
    const mime = IMAGE_MIME[extension];
    if (mime === undefined) return null;
    let timer: NodeJS.Timeout | undefined;
    try {
        const late = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`no answer in ${IMAGE_TIMEOUT_MS} ms`)), IMAGE_TIMEOUT_MS);
        });
        const content = await Promise.race([drive.use(MEDIA_DISK).getBytes(key), late]);
        return { name: `${name}${extension}`, content, mime };
    } catch (error) {
        logger.warn({ err: error, image: name }, "PDF: image left out");
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export async function mediaUrl(id: number | null): Promise<string | null> {
    return id === null ? null : ((await Media.find(id))?.url ?? null);
}

/**
 * The rows' photos as files, one per distinct photo, and the file each row shows. A photo that is gone
 * or slow is left out like any other image.
 */
export async function photoFiles(urls: readonly (string | null)[]): Promise<{ files: PdfFile[]; names: (string | null)[] }> {
    const distinct = [...new Set(urls.filter((url): url is string => url !== null))];
    const files = await Promise.all(distinct.map((url, index) => imageFile(`line-${index + 1}`, url)));
    const nameOf = new Map(distinct.map((url, index) => [url, files[index]?.name ?? null]));
    return {
        files: files.filter((file): file is PdfFile => file !== null),
        names: urls.map((url) => (url === null ? null : (nameOf.get(url) ?? null))),
    };
}

/** Answers with the file: financial and personal, so never stored, and never read as anything but a PDF. */
export function sendPdf(ctx: HttpContext, body: Buffer): void {
    ctx.response.header("Content-Type", "application/pdf");
    ctx.response.header("X-Content-Type-Options", "nosniff");
    ctx.response.header("Cache-Control", "private, no-store");
    ctx.response.send(body);
}
