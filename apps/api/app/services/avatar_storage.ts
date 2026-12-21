import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import sharp from "sharp";

import { deleteMediaObjects, processMedia, publicUrlForKey, putObject } from "#services/media_storage";
import type { VariantSpec } from "#transformers/media_settings_transformer";

/**
 * Profile photos (avatars), on the same object-storage pipeline as the media library
 * (`#services/media_storage`): bytes are processed in memory and written to the `media` Drive disk
 * (ArvanCloud in production, the spin's MinIO in dev, Drive's fake under Japa). Nothing touches the
 * server disk and no `media` row is created, so a photo never shows up in a shop's media library.
 *
 * **Key layout** — a staff account's photo belongs to the person, not to one shop
 * (`docs/multi-workspace.md` §5.1), so it lives under the account prefix:
 *
 *   accounts/{accountId}/avatar/{stableId}-thumbnail.webp   64 × 64
 *   accounts/{accountId}/avatar/{stableId}-medium.webp      128 × 128
 *   accounts/{accountId}/avatar/{stableId}-large.webp       256 × 256
 *
 * `stableId` is random per upload, so a replaced photo gets new keys (objects stay `immutable`
 * cached) and the previous set is deleted once the new one is committed.
 *
 * **Processing** — only JPEG, PNG and WebP are accepted, by the decoded format (the client's MIME
 * claim and extension are not trusted). The image is auto-oriented from EXIF, center-cropped to a
 * square and encoded to WebP at each size; sharp drops every metadata block (EXIF / GPS / XMP / ICC
 * comments). The panel's crop step already sends a square, so the server-side crop only matters
 * for API callers that send any other shape. No full-size original is kept: nothing displays an
 * avatar above 256px, and not keeping the camera original is the privacy-friendlier default.
 */

/** Largest accepted upload. */
export const AVATAR_MAX_UPLOAD_MB = 5;

/** Decoded formats an avatar may be. */
const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp"]);

/** Extensions the bodyparser accepts for the `avatar` field (a first, cheap gate before decoding). */
export const AVATAR_EXTNAMES = ["jpg", "jpeg", "png", "webp"];

/** The square renditions, smallest first. Names reuse the media variant names (`pickVariantUrl` works on them). */
export const AVATAR_VARIANTS: VariantSpec[] = [
    { name: "thumbnail", width: 64, height: 64, crop: true },
    { name: "medium", width: 128, height: 128, crop: true },
    { name: "large", width: 256, height: 256, crop: true },
];

/** One stored rendition. */
export interface StoredAvatarVariant {
    url: string;
    width: number;
    height: number;
}

/** The `accounts.avatar` column: `url` is the largest rendition; `variants` lists every size. */
export interface StoredAvatar {
    url: string;
    variants: Record<string, StoredAvatarVariant>;
}

/** The bytes are not a JPEG, PNG or WebP image (or do not decode at all). */
export class UnsupportedAvatarError extends Error {
    constructor() {
        super("avatar is not a JPEG, PNG or WebP image");
        this.name = "UnsupportedAvatarError";
    }
}

/** Key prefix holding one staff account's avatar objects. */
export function accountAvatarPrefix(accountId: bigint | number | string): string {
    return `accounts/${String(accountId)}/avatar`;
}

/** Key prefix holding one console operator's avatar objects (shown to shops beside their name on support tickets). */
export function operatorAvatarPrefix(operatorId: bigint | number | string): string {
    return `operators/${String(operatorId)}/avatar`;
}

/** Narrow the untyped jsonb column to a {@link StoredAvatar}, or `null` when unset / malformed. */
export function readStoredAvatar(value: unknown): StoredAvatar | null {
    if (value === null || typeof value !== "object") return null;
    const candidate = value as { url?: unknown; variants?: unknown };
    if (typeof candidate.url !== "string" || candidate.variants === null || typeof candidate.variants !== "object") {
        return null;
    }
    return candidate as StoredAvatar;
}

/** The MIME type of `bytes` by their decoded format. Throws {@link UnsupportedAvatarError} for anything but JPEG / PNG / WebP. */
async function acceptedImageMime(bytes: Buffer): Promise<string> {
    let format: string | undefined;
    try {
        format = (await sharp(bytes).metadata()).format;
    } catch {
        throw new UnsupportedAvatarError();
    }
    if (format === undefined || !ACCEPTED_FORMATS.has(format)) throw new UnsupportedAvatarError();
    return `image/${format}`;
}

/**
 * Validate, crop and store an uploaded photo under `prefix` (e.g. {@link accountAvatarPrefix}).
 * Returns the value for the `avatar` column. Throws {@link UnsupportedAvatarError} before anything is
 * written when the bytes are not an accepted image.
 */
export async function storeAvatar(tmpPath: string, prefix: string): Promise<StoredAvatar> {
    const bytes = await fs.readFile(tmpPath);
    const mime = await acceptedImageMime(bytes);

    /** The shared pipeline: EXIF rotate, metadata strip, `cover` / centre crop, WebP at the media variant quality. */
    const processed = await processMedia(bytes, mime, AVATAR_VARIANTS);
    if (!processed.transcoded || processed.variants.length !== AVATAR_VARIANTS.length) {
        throw new UnsupportedAvatarError();
    }

    const keyBase = `${prefix}/${randomBytes(16).toString("hex")}`;
    const variants: Record<string, StoredAvatarVariant> = {};
    await Promise.all(
        processed.variants.map(async (variant) => {
            const key = `${keyBase}-${variant.name}.webp`;
            await putObject(key, variant);
            variants[variant.name] = { url: publicUrlForKey(key), width: variant.width, height: variant.height };
        }),
    );
    return { url: variants.large!.url, variants };
}

/** Best-effort delete of every object behind a stored avatar (a missing object is not an error). */
export async function deleteAvatarObjects(avatar: StoredAvatar | null): Promise<void> {
    if (avatar === null) return;
    await deleteMediaObjects({ url: avatar.url, attributes: { variants: avatar.variants } });
}

/** The three rendition URLs the API exposes, or `null` when the user has no photo. */
export function avatarUrls(value: unknown): { small: string; medium: string; large: string } | null {
    const avatar = readStoredAvatar(value);
    if (avatar === null) return null;
    const pick = (name: string) => avatar.variants[name]?.url ?? avatar.url;
    return { small: pick("thumbnail"), medium: pick("medium"), large: pick("large") };
}
