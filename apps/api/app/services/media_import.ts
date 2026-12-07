import { isIPv4, isIPv6 } from "node:net";
import { extname } from "node:path";
import sharp, { type Metadata } from "sharp";

import { AiErrors } from "#exceptions/ai_error";
import type { McpRequestContext } from "#services/ai/grant_types";
import { ingestBytes, type ImageProcessOptions, sanitizeFilename, type SavedMediaFile } from "#services/media_storage";
import { safeFetch, SafeFetchError, type SafeFetchFailure } from "#services/net/safe_fetch";
import { InvalidSvgError } from "#services/svg_sanitizer";
import env from "#start/env";

/**
 * Media import from an image URL (`POST /admin/media/import`, `docs/mcp.md` §4.7, §5.7): fetched with
 * {@link safeFetch} (public HTTPS only, the resolved address pinned, no redirects), checked to be an
 * image within the size and pixel caps, then stored through the same pipeline as an upload
 * ({@link ingestBytes}: WebP, variants, SVG sanitizer, object storage).
 *
 * A grant request (an AI app) also meets the URL rules of §5.7, so the URL itself cannot carry data
 * out to an arbitrary host: no query or fragment, no IP literal, at most 512 characters, and the host
 * is one the owner listed in `media_import_hosts` (exact match) or the shop's own media origin.
 */

/** The download cap, whatever the media settings allow for uploads. */
export const MEDIA_IMPORT_MAX_BYTES = 20 * 1024 * 1024;
/** Total time for the download. */
export const MEDIA_IMPORT_TIMEOUT_MS = 15_000;
/** Decoded pixels (width × height × frames) an imported raster may have. */
export const MEDIA_IMPORT_MAX_PIXELS = 40_000_000;
/** The longest URL a grant may import. */
export const MEDIA_IMPORT_MAX_URL = 512;

/** Image types an import accepts, by the response's `Content-Type`, with the extension stored. */
const IMPORT_TYPES: Readonly<Record<string, string>> = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/avif": ".avif",
    "image/gif": ".gif",
    "image/svg+xml": ".svg",
};

/** sharp's format names for the raster types above. */
const RASTER_FORMATS = new Set(["jpeg", "png", "webp", "heif", "gif"]);

/** The media origin's host (`MEDIA_PUBLIC_URL`), or `null` when it is not a URL. */
function mediaHost(): string | null {
    try {
        return new URL(env.get("MEDIA_PUBLIC_URL")).hostname.toLowerCase();
    } catch {
        return null;
    }
}

/** The §5.7 URL rules for a grant request; 422 `E_MEDIA_IMPORT_HOST` on any miss. */
export function assertGrantImportUrl(raw: string, mcp: McpRequestContext): void {
    if (raw.length > MEDIA_IMPORT_MAX_URL) throw AiErrors.mediaImportHost();
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        throw AiErrors.mediaImportHost();
    }
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const invalid =
        url.protocol !== "https:" ||
        (url.port !== "" && url.port !== "443") ||
        url.username !== "" ||
        url.password !== "" ||
        raw.includes("?") ||
        raw.includes("#") ||
        isIPv4(host) ||
        isIPv6(host);
    if (invalid) throw AiErrors.mediaImportHost();
    const allowed = new Set(mcp.policy.mediaImportHosts.map((entry) => entry.toLowerCase()));
    const media = mediaHost();
    if (media) allowed.add(media);
    if (!allowed.has(host)) throw AiErrors.mediaImportHost();
}

/** A refused fetch as the import's error code. */
function fetchError(reason: SafeFetchFailure): Error {
    if (reason === "too_large") return AiErrors.mediaImportSize();
    if (reason === "invalid_url" || reason === "scheme" || reason === "port" || reason === "userinfo" || reason === "address") {
        return AiErrors.mediaImportHost();
    }
    return AiErrors.mediaImportFetch();
}

/** The response's media type without parameters, lower-cased. */
function mediaType(header: string | undefined): string {
    return (header ?? "").split(";")[0]!.trim().toLowerCase();
}

/** Refuses a raster that is not what it claims or decodes past {@link MEDIA_IMPORT_MAX_PIXELS}. */
async function assertRaster(bytes: Buffer): Promise<void> {
    let meta: Metadata;
    try {
        meta = await sharp(bytes, { limitInputPixels: MEDIA_IMPORT_MAX_PIXELS }).metadata();
    } catch {
        throw AiErrors.mediaImportType();
    }
    if (!meta.format || !RASTER_FORMATS.has(meta.format) || !meta.width || !meta.height) throw AiErrors.mediaImportType();
    if (meta.width * meta.height * (meta.pages ?? 1) > MEDIA_IMPORT_MAX_PIXELS) throw AiErrors.mediaImportSize();
}

/** A file name for the import: the URL's last path segment, with the extension of its type. */
function importFilename(url: string, ext: string): string {
    let segment = "image";
    try {
        segment = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "") || "image";
    } catch {
        segment = "image";
    }
    const base = sanitizeFilename(segment.slice(0, segment.length - extname(segment).length) || "image").slice(0, 120);
    return `${base}${ext}`;
}

/**
 * Downloads `url` and stores it as a new media item of the active tenant. `maxBytes` is the smaller of
 * {@link MEDIA_IMPORT_MAX_BYTES} and the shop's upload limit. Throws the `E_MEDIA_IMPORT_*` errors.
 */
export async function importMediaFromUrl(
    url: string,
    options: { mcp?: McpRequestContext; maxBytes: number; images: ImageProcessOptions },
): Promise<SavedMediaFile> {
    if (options.mcp) assertGrantImportUrl(url, options.mcp);
    const maxBytes = Math.min(options.maxBytes, MEDIA_IMPORT_MAX_BYTES);
    let response;
    try {
        response = await safeFetch(url, {
            maxBytes,
            accept: Object.keys(IMPORT_TYPES).join(", "),
            totalTimeoutMs: MEDIA_IMPORT_TIMEOUT_MS,
        });
    } catch (error) {
        if (error instanceof SafeFetchError) throw fetchError(error.reason);
        throw error;
    }
    if (response.status !== 200 || response.body.length === 0) throw AiErrors.mediaImportFetch();
    const mime = mediaType(response.headers["content-type"]);
    const ext = IMPORT_TYPES[mime];
    if (!ext) throw AiErrors.mediaImportType();
    if (mime !== "image/svg+xml") await assertRaster(response.body);
    try {
        return await ingestBytes({ bytes: response.body, mime, ext, filename: importFilename(url, ext), images: options.images });
    } catch (error) {
        if (error instanceof InvalidSvgError) throw AiErrors.mediaImportType();
        throw error;
    }
}
