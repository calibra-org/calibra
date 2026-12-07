import type { MultipartFile } from "@adonisjs/core/bodyparser";
import app from "@adonisjs/core/services/app";
import drive from "@adonisjs/drive/services/main";
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import sharp, { type ResizeOptions } from "sharp";

import { InvalidSvgError, isSvgPayload, sanitizeSvg, SVG_MIME } from "#services/svg_sanitizer";
import { currentTenantId } from "#services/tenant_context";
import env from "#start/env";
import type { VariantSpec } from "#transformers/media_settings_transformer";

/**
 * Object-storage media pipeline. Every upload (and every seeded / migrated file) is processed in
 * memory and written to the S3-compatible `media` Drive disk (`config/drive.ts`) — ArvanCloud
 * Object Storage in production, the per-spin MinIO in dev, Drive's fake under Japa. **Nothing is
 * written to the server disk.** Browsers fetch objects straight from `MEDIA_PUBLIC_URL` (the
 * bucket or a CDN in front of it); the api never proxies image bytes.
 *
 * **Key layout** — tenant-namespaced so one shop's media can be listed / deleted / exported
 * together with a single prefix operation:
 *
 *   tenants/{tenantId}/media/{yyyy}/{mm}/{stableId}.webp            original (re-encoded)
 *   tenants/{tenantId}/media/{yyyy}/{mm}/{stableId}-{variant}.webp  thumbnail / medium / large
 *
 * (`{yyyy}/{mm}` is dropped when the tenant's Media settings turn `organize_uploads_by_date` off.)
 * The `stableId` is 16 random bytes, so a key is never reused for different bytes — every object
 * is written with `Cache-Control: public, max-age=31536000, immutable`.
 *
 * **Compression** — raster images are auto-oriented from EXIF (`rotate()`), capped at
 * {@link MAX_ORIGINAL_EDGE}px on the longest edge, re-encoded to WebP at {@link ORIGINAL_WEBP_QUALITY} and
 * stripped of all metadata (EXIF/GPS/XMP — sharp drops it unless asked to keep it). The configured
 * variants are generated from the same decoded source, also as WebP. GIF, animated rasters and
 * non-images are stored byte-for-byte with their own MIME type and no variants.
 *
 * **SVG** is never stored as uploaded. Anything that claims SVG — or sniffs as SVG/XML behind an
 * image claim (see `isSvgPayload`) — is sanitized by `#services/svg_sanitizer` (DOMPurify SVG
 * profile + a strict reference policy) and the sanitized document is stored as `image/svg+xml`
 * under a `.svg` key; bytes that do not parse as SVG throw {@link InvalidSvgError} (422 on upload).
 *
 * **Content-Disposition** — the bucket cannot attach a `Content-Security-Policy` header per object
 * (S3 object metadata has no such field), so a file opened directly from `MEDIA_PUBLIC_URL` renders
 * with the bucket origin's defaults. `image/*` objects are therefore the only ones written
 * `inline`: rasters are re-encoded or inert, and an `image/svg+xml` object can only exist after
 * sanitizing. Every other type (HTML, XML, PDF, text, archives, …) is written `attachment`, so a
 * browser downloads it instead of rendering an active document on the media origin. See
 * {@link contentDispositionFor}.
 *
 * **Tenant isolation** is enforced twice: the `media.tenant_id` RLS row guard decides which rows a
 * tenant can see, and the key prefix keeps each tenant's objects in its own namespace. Keys embed
 * an unguessable `stableId`, and the bucket grants anonymous *read* of individual objects only
 * (no anonymous listing), so a tenant can neither enumerate nor guess another's media.
 *
 * Rows written before this pipeline still carry legacy `…/uploads/t{id}/…` URLs served from the
 * local disk. `node ace media:migrate-to-object-storage` moves them; until then the `/uploads/*`
 * route keeps serving them (and redirects to the bucket once migrated). See {@link legacyObjectKey}.
 */

/** The Drive disk holding media objects. */
export const MEDIA_DISK = "media";

/** Longest-edge cap for stored originals. Anything larger is downscaled before encoding. */
export const MAX_ORIGINAL_EDGE = 2000;

/**
 * WebP quality for the stored original. It is the master every storefront rendition is re-encoded
 * from (the image optimizer resizes and compresses it again per screen), so it stays near-lossless:
 * a second lossy pass on a q80 master shows as banding and smear on gradients and glossy products.
 * Shoppers never download it directly, so this costs storage, not bandwidth.
 */
export const ORIGINAL_WEBP_QUALITY = 90;

/** WebP quality for the pre-sized variants served as-is (admin thumbnails, small cells). */
export const WEBP_QUALITY = 80;

/** Keys are immutable (random id per upload), so caches may hold objects forever. */
const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

/** MIME types we never run through sharp — vector + animated formats resize poorly or not at all. */
const NON_RASTER = new Set(["image/svg+xml", "image/gif"]);

/** Extension → MIME for byte sources with no bodyparser to infer from (seed assets, legacy files). */
const EXT_MIME: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".tif": "image/tiff",
    ".tiff": "image/tiff",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".pdf": "application/pdf",
};

/** Legacy local upload root, relative to the app root. Read-only now: nothing new lands here. */
const LEGACY_STORAGE_SUBPATH = "storage/uploads";

/** URL prefix of the legacy `/uploads/*` route. */
const LEGACY_PUBLIC_PATH_PREFIX = "/uploads";

export interface SavedMediaFile {
    /** Absolute public URL of the stored original (`<MEDIA_PUBLIC_URL>/<key>`). */
    url: string;
    /** Object key of the original inside the media bucket. */
    key: string;
    /** Original filename as the user uploaded it (sanitized). */
    filename: string;
    /** MIME type of the **stored** original (`image/webp` once re-encoded). */
    mime: string | null;
    /** Size in bytes of the stored original. */
    sizeBytes: number;
    /** `"image"` for image MIME types, `"file"` otherwise. */
    kind: "image" | "file";
    /** Pixel width of the stored original, or `null` for non-rasters / failed decode. */
    width: number | null;
    /** Pixel height of the stored original, or `null` for non-rasters / failed decode. */
    height: number | null;
    /** Generated resized renditions keyed by preset name (`thumbnail` / `medium` / `large`). */
    variants: Record<string, SavedVariant>;
}

/** A generated resized rendition's public URL + output dimensions. */
export interface SavedVariant {
    url: string;
    width: number;
    height: number;
}

/** Image-processing inputs derived from the Media settings group (see `toMediaUploadConfig`). */
export interface ImageProcessOptions {
    /** When `false`, keys skip the `{yyyy}/{mm}` segment. */
    organizeByDate: boolean;
    /** Resized renditions to generate from the original (skipped for SVG/GIF/non-images). */
    variants: VariantSpec[];
}

/**
 * `Content-Disposition` for a stored object: `inline` only for images (which, for SVG, means the
 * sanitized output — unsanitized SVG never reaches the bucket), `attachment` for everything else.
 */
export function contentDispositionFor(mime: string | null): "inline" | "attachment" {
    return mime?.toLowerCase().startsWith("image/") ? "inline" : "attachment";
}

/** One encoded object ready to be written. */
interface EncodedObject {
    bytes: Buffer;
    mime: string | null;
    width: number | null;
    height: number | null;
}

/**
 * The pure (I/O-free) result of running bytes through the pipeline. `transcoded` tells whether the
 * original was re-encoded to WebP (and therefore whether its key should end in `.webp`).
 */
export interface ProcessedMedia {
    original: EncodedObject;
    transcoded: boolean;
    /** Key suffix overriding the caller's pass-through extension (`.svg` for sanitized SVG). */
    extension?: string;
    variants: Array<EncodedObject & { name: string; width: number; height: number }>;
}

/**
 * Sanitize a user-supplied filename. Strips path separators, collapses whitespace, drops
 * suspicious chars. Keeps the extension intact for display / download naming.
 */
export function sanitizeFilename(input: string | null | undefined): string {
    const safe = (input ?? "media")
        .replace(/[\\/]/g, "_")
        .replace(/\s+/g, "_")
        .replace(/[^A-Za-z0-9._-]/g, "_");
    return safe.length === 0 ? "media" : safe;
}

/** 16-byte random hex token — the immutable, unguessable part of every object key. */
function makeStableId(): string {
    return randomBytes(16).toString("hex");
}

/** Base URL objects are publicly served from, without a trailing slash. */
export function mediaPublicBaseUrl(): string {
    return env.get("MEDIA_PUBLIC_URL").replace(/\/+$/, "");
}

/** Public URL for an object key. */
export function publicUrlForKey(key: string): string {
    return `${mediaPublicBaseUrl()}/${key}`;
}

/** Inverse of {@link publicUrlForKey}: the object key behind a bucket URL, or `null` for any other URL. */
export function keyFromPublicUrl(url: string): string | null {
    const base = `${mediaPublicBaseUrl()}/`;
    if (!url.startsWith(base)) return null;
    const key = url.slice(base.length);
    if (key.length === 0 || key.includes("..")) return null;
    return key;
}

/** Key prefix holding every media object of one tenant (`tenants/{id}/media`). */
export function tenantMediaPrefix(tenantId: bigint | number | string): string {
    return `tenants/${String(tenantId)}/media`;
}

/** Whether a MIME type is a raster image the pipeline should decode + re-encode. */
function isProcessableRaster(mime: string | null): boolean {
    return mime !== null && mime.startsWith("image/") && !NON_RASTER.has(mime);
}

/** Byte-for-byte pass-through result (non-rasters, animations, decode failures). */
function passThrough(bytes: Buffer, mime: string | null): ProcessedMedia {
    return { original: { bytes, mime, width: null, height: null }, transcoded: false, variants: [] };
}

/**
 * Run bytes through the compression pipeline without any I/O — the single source of truth shared
 * by uploads, seed ingestion, the variant backfill and the object-storage migration (whose
 * `--dry-run` measures savings with exactly the encoder settings production uses).
 *
 * SVG (claimed, or sniffed from the bytes — `options.ext` is the source's extension, part of the
 * claim) is sanitized and returned as `image/svg+xml` with a `.svg` extension; bytes that claim or
 * sniff as SVG but are not a valid SVG document throw {@link InvalidSvgError}.
 *
 * Otherwise best-effort: a raster decode failure (corrupt upload, exotic codec) degrades to a
 * pass-through of the original bytes rather than throwing, so the upload still succeeds and the
 * original still lands in the bucket — only the dimensions and variants are missing.
 */
export async function processMedia(
    bytes: Buffer,
    mime: string | null,
    variants: VariantSpec[],
    options: { ext?: string | null } = {},
): Promise<ProcessedMedia> {
    if (isSvgPayload(bytes, mime, options.ext ?? null)) {
        return {
            original: { bytes: sanitizeSvg(bytes), mime: SVG_MIME, width: null, height: null },
            transcoded: false,
            extension: ".svg",
            variants: [],
        };
    }
    if (!isProcessableRaster(mime)) return passThrough(bytes, mime);
    try {
        const meta = await sharp(bytes).metadata();
        /** Animated WebP/AVIF keep their frames — a single-frame re-encode would silently drop them. */
        if ((meta.pages ?? 1) > 1) return passThrough(bytes, mime);

        const source = sharp(bytes).rotate();
        const original = await source
            .clone()
            .resize({ width: MAX_ORIGINAL_EDGE, height: MAX_ORIGINAL_EDGE, fit: "inside", withoutEnlargement: true })
            .webp({ quality: ORIGINAL_WEBP_QUALITY })
            .toBuffer({ resolveWithObject: true });

        const renditions: ProcessedMedia["variants"] = [];
        for (const v of variants) {
            const fit: ResizeOptions = v.crop
                ? { fit: "cover", position: "centre" }
                : { fit: "inside", withoutEnlargement: true };
            const out = await source
                .clone()
                .resize(v.width, v.height, fit)
                .webp({ quality: WEBP_QUALITY })
                .toBuffer({ resolveWithObject: true });
            renditions.push({
                name: v.name,
                bytes: out.data,
                mime: "image/webp",
                width: out.info.width,
                height: out.info.height,
            });
        }

        return {
            original: { bytes: original.data, mime: "image/webp", width: original.info.width, height: original.info.height },
            transcoded: true,
            variants: renditions,
        };
    } catch {
        return passThrough(bytes, mime);
    }
}

/** Write one object to the media bucket with immutable public caching. */
export async function putObject(key: string, object: EncodedObject): Promise<void> {
    await drive.use(MEDIA_DISK).put(key, object.bytes, {
        contentType: object.mime ?? "application/octet-stream",
        contentDisposition: contentDispositionFor(object.mime),
        cacheControl: IMMUTABLE_CACHE_CONTROL,
        visibility: "public",
    });
}

/**
 * Write a processed media item under `keyBase` (a key without extension): the original at
 * `{keyBase}{ext}` and each variant at `{keyBase}-{name}.webp`. `passThroughExt` is the extension
 * used when the original was not re-encoded (it keeps its own format and therefore its own suffix).
 */
export async function storeProcessed(
    keyBase: string,
    processed: ProcessedMedia,
    passThroughExt: string,
): Promise<{ key: string; url: string; variants: Record<string, SavedVariant> }> {
    const key = `${keyBase}${processed.transcoded ? ".webp" : (processed.extension ?? passThroughExt)}`;
    await putObject(key, processed.original);
    const variants: Record<string, SavedVariant> = {};
    await Promise.all(
        processed.variants.map(async (v) => {
            const variantKey = `${keyBase}-${v.name}.webp`;
            await putObject(variantKey, v);
            variants[v.name] = { url: publicUrlForKey(variantKey), width: v.width, height: v.height };
        }),
    );
    return { key, url: publicUrlForKey(key), variants };
}

/** `tenants/{id}/media[/{yyyy}/{mm}]/{stableId}` for the active tenant. */
function newKeyBase(organizeByDate: boolean): string {
    const segments = [tenantMediaPrefix(currentTenantId())];
    if (organizeByDate) {
        const now = new Date();
        segments.push(String(now.getUTCFullYear()), String(now.getUTCMonth() + 1).padStart(2, "0"));
    }
    segments.push(makeStableId());
    return segments.join("/");
}

/**
 * Process + store bytes as a brand-new media item for the active tenant (the upload, the URL import
 * and the seed ingest all land here, so every path gets the same WebP, variants and SVG sanitizer).
 */
export async function ingestBytes(input: {
    bytes: Buffer;
    mime: string | null;
    ext: string;
    filename: string;
    images?: ImageProcessOptions;
}): Promise<SavedMediaFile> {
    const processed = await processMedia(input.bytes, input.mime, input.images?.variants ?? [], { ext: input.ext });
    const stored = await storeProcessed(newKeyBase(input.images?.organizeByDate ?? true), processed, input.ext);
    return {
        url: stored.url,
        key: stored.key,
        filename: input.filename,
        mime: processed.original.mime,
        sizeBytes: processed.original.bytes.byteLength,
        kind: processed.original.mime?.startsWith("image/") ? "image" : "file",
        width: processed.original.width,
        height: processed.original.height,
        variants: stored.variants,
    };
}

/**
 * Persist a single uploaded {@link MultipartFile} to the media bucket and return the metadata the
 * controller needs to insert a row. The bodyparser has already enforced the size limit; the file's
 * temp copy is read into memory, processed and uploaded — it is never moved into app storage.
 */
export async function save(file: MultipartFile, options: { images?: ImageProcessOptions } = {}): Promise<SavedMediaFile> {
    if (!file.tmpPath) throw new Error("media upload has no temp file to read");
    const filename = sanitizeFilename(file.clientName);
    const ext = (extname(filename) || (file.extname ? `.${file.extname}` : "")).toLowerCase();
    const bytes = await fs.readFile(file.tmpPath);
    return ingestBytes({ bytes, mime: inferMime(file), ext, filename, images: options.images });
}

/**
 * Ingest a file already on disk (e.g. a committed seed asset) into the media bucket — the
 * request-less twin of {@link save}. Returns the same {@link SavedMediaFile} shape so seeders /
 * import scripts produce rows identical to real uploads.
 */
export async function ingestFile(
    sourceAbsPath: string,
    options: {
        /** @deprecated Ignored — public URLs now come from `MEDIA_PUBLIC_URL`. */
        baseUrl?: string;
        organizeByDate?: boolean;
        variants?: VariantSpec[];
        filename?: string;
    },
): Promise<SavedMediaFile> {
    const ext = extname(sourceAbsPath).toLowerCase();
    const bytes = await fs.readFile(sourceAbsPath);
    return ingestBytes({
        bytes,
        mime: EXT_MIME[ext] ?? null,
        ext,
        filename: options.filename ?? basename(sourceAbsPath),
        images: { organizeByDate: options.organizeByDate ?? true, variants: options.variants ?? [] },
    });
}

/**
 * Regenerate variants for an existing bucket-hosted media row from its stored original. Returns
 * `null` when the URL isn't a bucket object (external rows, or legacy `/uploads/` rows — migrate
 * those with `media:migrate-to-object-storage`) or the original is missing / not a raster.
 */
export async function regenerateVariants(
    url: string,
    mime: string | null,
    variants: VariantSpec[],
): Promise<{ width: number | null; height: number | null; variants: Record<string, SavedVariant> } | null> {
    const key = keyFromPublicUrl(url);
    if (key === null || !isProcessableRaster(mime)) return null;
    const disk = drive.use(MEDIA_DISK);
    if (!(await disk.exists(key))) return null;
    const bytes = Buffer.from(await disk.getBytes(key));
    let processed: ProcessedMedia;
    try {
        processed = await processMedia(bytes, mime, variants, { ext: extname(key) });
    } catch (error) {
        /** A stored object that is really (invalid) SVG has no raster to resize. */
        if (error instanceof InvalidSvgError) return null;
        throw error;
    }
    if (!processed.transcoded) return null;
    const keyBase = key.slice(0, key.length - extname(key).length);
    const out: Record<string, SavedVariant> = {};
    for (const v of processed.variants) {
        const variantKey = `${keyBase}-${v.name}.webp`;
        await putObject(variantKey, v);
        out[v.name] = { url: publicUrlForKey(variantKey), width: v.width, height: v.height };
    }
    const meta = await sharp(bytes).metadata();
    return { width: meta.width ?? null, height: meta.height ?? null, variants: out };
}

/**
 * Compose the MIME type from the bodyparser parts. Adonis stores `type/subtype` separately on
 * `MultipartFile`; the headers may already carry a full string, so we prefer that when present.
 */
function inferMime(file: MultipartFile): string | null {
    if (typeof file.headers?.["content-type"] === "string" && file.headers["content-type"].length > 0) {
        return file.headers["content-type"].split(";")[0]?.trim() ?? null;
    }
    if (file.type && file.subtype) return `${file.type}/${file.subtype}`;
    return null;
}

/** Variant URLs recorded on a media row's `attributes.variants`. */
function variantUrlsOf(attributes: unknown): string[] {
    if (attributes === null || typeof attributes !== "object" || !("variants" in attributes)) return [];
    const variants = (attributes as { variants?: unknown }).variants;
    if (variants === null || typeof variants !== "object") return [];
    return Object.values(variants as Record<string, { url?: unknown }>)
        .map((v) => v?.url)
        .filter((u): u is string => typeof u === "string");
}

/**
 * Delete every object backing a media row — the original and each recorded variant. Bucket rows
 * delete their objects; legacy `/uploads/` rows unlink their local files. Best-effort: a missing
 * object or a storage hiccup is swallowed so a partial cleanup never bubbles a 500 after the row
 * itself is gone (the DB row is the source of truth; an orphaned object is harmless).
 */
export async function deleteMediaObjects(row: { url: string; attributes?: unknown }): Promise<void> {
    const urls = [row.url, ...variantUrlsOf(row.attributes)];
    const keys = urls.map(keyFromPublicUrl).filter((k): k is string => k !== null);
    if (keys.length > 0) {
        const disk = drive.use(MEDIA_DISK);
        await Promise.all(
            keys.map(async (key) => {
                try {
                    await disk.delete(key);
                } catch {
                    /* swallow — see JSDoc */
                }
            }),
        );
        return;
    }
    await deleteLegacyFile(row.url);
}

/**
 * Relative path (under the legacy storage root) of a legacy `/uploads/…` URL, or `null` for any
 * other URL.
 */
export function legacyRelativePath(url: string): string | null {
    const marker = `${LEGACY_PUBLIC_PATH_PREFIX}/`;
    const idx = url.indexOf(marker);
    if (idx === -1) return null;
    const relative = url.slice(idx + marker.length).split(/[?#]/)[0] ?? "";
    return relative.length === 0 ? null : relative;
}

/** Extensions the pipeline re-encodes to WebP (used to predict migrated keys without decoding). */
const RASTER_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif", ".tif", ".tiff"]);

/**
 * Deterministic bucket key for a legacy upload path. `t{tenantId}/[yyyy/mm/]{id}[-variant].{ext}`
 * maps to `tenants/{tenantId}/media/[yyyy/mm/]{id}[-variant].{ext'}`, where `ext'` is `.webp` for
 * rasters (which the migration re-encodes) and unchanged otherwise. The migration writes exactly
 * these keys, which is what lets the `/uploads/*` route redirect old URLs to the bucket without a
 * database lookup. Returns `null` for a path without the `t{id}/` tenant segment.
 */
export function legacyObjectKey(relativePath: string, transcoded?: boolean): string | null {
    const match = /^t(\d+)\/(.+)$/.exec(relativePath);
    if (match === null) return null;
    const [, tenantId, rest] = match as unknown as [string, string, string];
    if (rest.includes("..")) return null;
    const ext = extname(rest);
    const stem = rest.slice(0, rest.length - ext.length);
    const reencoded = transcoded ?? RASTER_EXTS.has(ext.toLowerCase());
    return `${tenantMediaPrefix(tenantId)}/${stem}${reencoded ? ".webp" : ext}`;
}

/**
 * Resolve a legacy `/uploads/...` request to an absolute file-system path under the legacy storage
 * root. Returns `null` for any path that escapes the root (path traversal, absolute paths in the
 * request, weird `..` segments).
 */
export function resolveServePath(requestedSegments: readonly string[]): string | null {
    if (requestedSegments.length === 0) return null;
    const joined = requestedSegments.join("/");
    if (joined.includes("..") || joined.startsWith("/")) return null;
    const root = legacyStorageRoot();
    const absolute = resolve(root, joined);
    const rootWithSep = root.endsWith(sep) ? root : `${root}${sep}`;
    if (absolute !== root && !absolute.startsWith(rootWithSep)) return null;
    return absolute;
}

/** Absolute legacy local upload root (read-only; only the migration and `/uploads/*` touch it). */
export function legacyStorageRoot(): string {
    return resolve(app.makePath(LEGACY_STORAGE_SUBPATH));
}

/** Absolute path of a legacy relative upload path. */
export function legacyPathFor(relative: string): string {
    return join(legacyStorageRoot(), relative);
}

/** Unlink a legacy local original + its `-{variant}` siblings, then prune an emptied directory. */
async function deleteLegacyFile(url: string): Promise<void> {
    const relative = legacyRelativePath(url);
    if (relative === null) return;
    const target = resolveServePath(relative.split("/"));
    if (target === null) return;
    const ext = extname(target);
    const base = target.slice(0, target.length - ext.length);
    for (const path of [target, ...["thumbnail", "medium", "large"].map((n) => `${base}-${n}${ext}`)]) {
        try {
            await fs.unlink(path);
        } catch {
            /* missing file — swallow */
        }
    }
    try {
        const parent = dirname(target);
        if ((await fs.readdir(parent)).length === 0) await fs.rmdir(parent);
    } catch {
        /* swallow */
    }
}

/** Best-effort MIME for a legacy row whose `mime` column is empty. */
export function mimeFromExtension(path: string): string | null {
    return EXT_MIME[extname(path).toLowerCase()] ?? null;
}
