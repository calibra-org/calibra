import drive from "@adonisjs/drive/services/main";

import { MEDIA_DISK, publicUrlForKey, putObject, SHARED_SAMPLES_PREFIX } from "#services/media_storage";
import type { ShopKind } from "#services/samples/sample_kinds";
import {
    SAMPLE_PHOTO_VARIANTS,
    type SamplePack,
    samplePacks,
    samplePhotoBytes,
    type SamplePhotoFile,
    samplePhotos,
    samplePhotosDigest,
    type SamplePhotoVariant,
} from "#services/samples/sample_packs";

/** A published photo, ready to become a media row of any shop. */
export interface PublishedSamplePhoto {
    url: string;
    original: SamplePhotoFile;
    attributes: { variants: Record<string, { url: string; width: number; height: number }> };
}

/** How many files travel to the bucket at once. */
const PARALLEL_UPLOADS = 8;
/** A bucket sometimes leaves one upload hanging for half a minute while the next takes 100 ms, so a slow one is sent again. */
const UPLOAD_TIMEOUT_MS = 8_000;
const UPLOAD_TRIES = 5;

/** The packs this process knows to be in the bucket, or is publishing now. */
const published = new Map<ShopKind, Promise<void>>();

/** Forgets what was published (a test swaps the bucket). */
export function forgetPublishedSamplePhotos(): void {
    published.clear();
}

const photosOf = (pack: SamplePack) => [
    ...new Set(pack.categories.flatMap((category) => category.products.map((product) => product.photo))),
];

const keyOf = (digest: string, photo: string, variant: SamplePhotoVariant) =>
    `${SHARED_SAMPLES_PREFIX}${digest}/${photo}${variant === "original" ? "" : `-${variant}`}.webp`;

async function withTimeout<T>(work: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
        return await Promise.race([
            work,
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => reject(new Error("the bucket did not answer in time")), UPLOAD_TIMEOUT_MS);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

/** Runs an idempotent bucket call until it answers, a few times at most. */
async function insist<T>(call: () => Promise<T>): Promise<T> {
    for (let tryNumber = 1; ; tryNumber += 1) {
        try {
            return await withTimeout(call());
        } catch (error) {
            if (tryNumber === UPLOAD_TRIES) throw error;
        }
    }
}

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

/** Uploads a pack's photos unless they are there. The marker file goes last, so it stands for a complete pack. */
async function publishPack(pack: SamplePack): Promise<void> {
    const digest = await samplePhotosDigest();
    const sizes = await samplePhotos();
    const marker = `${SHARED_SAMPLES_PREFIX}${digest}/${pack.key}.json`;
    if (await insist(() => drive.use(MEDIA_DISK).exists(marker))) return;
    const tasks: Array<() => Promise<void>> = [];
    for (const photo of photosOf(pack)) {
        const files = sizes[photo];
        if (!files) throw new Error(`sample photo ${photo} is not in photos.json`);
        for (const variant of SAMPLE_PHOTO_VARIANTS) {
            const { width, height } = files[variant];
            tasks.push(async () => {
                const bytes = await samplePhotoBytes(photo, variant);
                await insist(() => putObject(keyOf(digest, photo, variant), { bytes, mime: "image/webp", width, height }));
            });
        }
    }
    await runPool(tasks);
    const bytes = Buffer.from(JSON.stringify({ photos: photosOf(pack) }));
    await insist(() => putObject(marker, { bytes, mime: "application/json", width: null, height: null }));
}

/**
 * The photos of a pack, as media rows can point at them. They are published once for every shop, under a
 * key that names their content, and no shop can delete or rewrite them (`isSharedObjectKey`), so filling a
 * shop waits for no upload. Only the first shop of a kind after new photos ship may have to.
 */
export async function publishedSamplePhotos(pack: SamplePack): Promise<Map<string, PublishedSamplePhoto>> {
    let publishing = published.get(pack.key);
    if (!publishing) {
        publishing = publishPack(pack);
        published.set(pack.key, publishing);
        publishing.catch(() => published.delete(pack.key));
    }
    await publishing;

    const digest = await samplePhotosDigest();
    const sizes = await samplePhotos();
    return new Map(
        photosOf(pack).map((photo) => {
            const files = sizes[photo]!;
            const variants: PublishedSamplePhoto["attributes"]["variants"] = {};
            for (const variant of SAMPLE_PHOTO_VARIANTS) {
                if (variant === "original") continue;
                const { width, height } = files[variant];
                variants[variant] = { url: publicUrlForKey(keyOf(digest, photo, variant)), width, height };
            }
            const url = publicUrlForKey(keyOf(digest, photo, "original"));
            return [photo, { url, original: files.original, attributes: { variants } }];
        }),
    );
}

/** Publishes every pack that is not in the bucket yet, one after the other. */
export async function publishAllSamplePhotos(): Promise<void> {
    for (const pack of (await samplePacks()).kinds) await publishedSamplePhotos(pack);
}
