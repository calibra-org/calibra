import logger from "@adonisjs/core/services/logger";
import { randomBytes } from "node:crypto";

import { deleteMediaObjects, publicUrlForKey, putObject, tenantMediaPrefix } from "#services/media_storage";
import {
    SAMPLE_PHOTO_VARIANTS,
    type SamplePack,
    samplePhotoBytes,
    type SamplePhotoFile,
    samplePhotos,
} from "#services/samples/sample_packs";

/** A photo in the shop's own folder of the media bucket, ready to become a media row. */
export interface UploadedSamplePhoto {
    url: string;
    original: SamplePhotoFile;
    attributes: { variants: Record<string, { url: string; width: number; height: number }> };
}

/** How many files travel to the bucket at once. */
const PARALLEL_UPLOADS = 16;

/** Runs the tasks a few at a time. After a failure no new one starts, and the error is thrown once the running ones ended. */
async function runPool(tasks: ReadonlyArray<() => Promise<void>>): Promise<void> {
    const queue = tasks.slice();
    const workers = Array.from({ length: Math.min(PARALLEL_UPLOADS, queue.length) }, async () => {
        for (let task = queue.shift(); task; task = queue.shift()) {
            await task().catch((error: unknown) => {
                queue.length = 0;
                throw error;
            });
        }
    });
    const failed = (await Promise.allSettled(workers)).find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
}

/**
 * Puts every photo of a pack into the shop's own folder, with the media pipeline's key layout and four
 * files each, already encoded (`scripts/build-sample-packs.mjs`), so nothing is resized here. A shop
 * never points at a shared object: deleting a media item deletes its files. All or nothing: when one
 * upload fails the others are removed again and the error is thrown.
 */
export async function uploadSamplePhotos(tenantId: bigint, pack: SamplePack): Promise<Map<string, UploadedSamplePhoto>> {
    const sizes = await samplePhotos();
    const now = new Date();
    const folder = `${tenantMediaPrefix(tenantId)}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const uploaded = new Map<string, UploadedSamplePhoto>();
    const tasks: Array<() => Promise<void>> = [];

    for (const photo of new Set(pack.categories.flatMap((category) => category.products.map((product) => product.photo)))) {
        const files = sizes[photo];
        if (!files) throw new Error(`sample photo ${photo} is not in photos.json`);
        const base = `${folder}/${randomBytes(16).toString("hex")}`;
        const variants: UploadedSamplePhoto["attributes"]["variants"] = {};
        for (const variant of SAMPLE_PHOTO_VARIANTS) {
            const key = variant === "original" ? `${base}.webp` : `${base}-${variant}.webp`;
            const { width, height } = files[variant];
            if (variant !== "original") variants[variant] = { url: publicUrlForKey(key), width, height };
            tasks.push(async () => {
                await putObject(key, { bytes: await samplePhotoBytes(photo, variant), mime: "image/webp", width, height });
            });
        }
        uploaded.set(photo, { url: publicUrlForKey(`${base}.webp`), original: files.original, attributes: { variants } });
    }

    try {
        await runPool(tasks);
    } catch (error) {
        await discardSamplePhotos(uploaded.values());
        throw error;
    }
    return uploaded;
}

/** Best effort: removes uploaded files no media row will ever point at. */
export async function discardSamplePhotos(photos: Iterable<{ url: string; attributes?: unknown }>): Promise<void> {
    try {
        await Promise.all([...photos].map((photo) => deleteMediaObjects(photo)));
    } catch (error) {
        logger.warn({ err: error }, "sample photos not cleaned up");
    }
}
