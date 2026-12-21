import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";
import { promises as fs } from "node:fs";
import path from "node:path";

import { operatorAvatarPrefix, readStoredAvatar, storeAvatar } from "#services/avatar_storage";
import { defaultDemoCacheDir } from "#services/dev_demo_catalog/guard";

/**
 * **LOCAL DEVELOPMENT AND STAGING'S VOLTA ONLY.** A profile photo for the demo support operator
 * «سارا رحیمی», so shops see a face beside her replies. The bytes are never committed: they are
 * downloaded once into the demo cache (outside the checkout), then stored through the same avatar
 * pipeline as an upload (`storeAvatar`: object storage, WebP renditions, metadata stripped). An
 * operator who already has a photo keeps it; a failed download leaves her initials. Source and
 * licence: `operator_photo.SOURCES.md` next to this file.
 */

/** A stock headshot under the Pexels License (free to use, no attribution required). */
export const OPERATOR_PHOTO = {
    page: "https://www.pexels.com/photo/774909/",
    url: "https://images.pexels.com/photos/774909/pexels-photo-774909.jpeg?auto=compress&cs=tinysrgb&w=600&h=600&fit=crop",
    cacheName: "pexels-774909.jpg",
} as const;

/** Downloads the photo, `null` when it cannot. Replaceable so tests never touch the network. */
export type PhotoFetcher = (url: string) => Promise<Buffer | null>;

async function fetchPhoto(url: string): Promise<Buffer | null> {
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) return null;
        return Buffer.from(await response.arrayBuffer());
    } catch {
        return null;
    }
}

let fetcher: PhotoFetcher = fetchPhoto;

/** Replaces the downloader; `null` restores the real one. */
export function setOperatorPhotoFetcher(next: PhotoFetcher | null): void {
    fetcher = next ?? fetchPhoto;
}

/**
 * Gives `operatorId` the demo headshot unless they already have a photo. Returns what happened:
 * `kept` (had one), `set`, or `skipped` (the download failed; initials stay).
 */
export async function ensureOperatorPhoto(
    operatorId: number,
    log?: (message: string) => void,
): Promise<"kept" | "set" | "skipped"> {
    const admin = db.connection("postgres_admin");
    const row = (await admin.from("platform_users").where("id", operatorId).select("avatar").first()) as
        | { avatar: unknown }
        | undefined;
    if (!row) return "skipped";
    if (readStoredAvatar(row.avatar) !== null) return "kept";

    const cacheDir = path.join(defaultDemoCacheDir(), "support");
    const cached = path.join(cacheDir, OPERATOR_PHOTO.cacheName);
    const have = await fs
        .stat(cached)
        .then((stat) => stat.size > 0)
        .catch(() => false);
    if (!have) {
        const bytes = await fetcher(OPERATOR_PHOTO.url);
        if (bytes === null) {
            log?.(`operator photo: could not download ${OPERATOR_PHOTO.page}; keeping initials`);
            return "skipped";
        }
        await fs.mkdir(cacheDir, { recursive: true });
        await fs.writeFile(cached, bytes);
    }
    try {
        const stored = await storeAvatar(cached, operatorAvatarPrefix(operatorId));
        await admin
            .from("platform_users")
            .where("id", operatorId)
            .update({ avatar: JSON.stringify(stored), updated_at: DateTime.utc().toJSDate() });
        return "set";
    } catch (error) {
        log?.(`operator photo: ${(error as Error).message}; keeping initials`);
        return "skipped";
    }
}
