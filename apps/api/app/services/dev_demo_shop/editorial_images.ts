import Media from "#models/media";
import type { DemoPicture } from "#services/dev_demo_shop/posts_content/blocks";
import type { EditorialImage } from "#services/dev_demo_shop/posts_content/types";
import { importMediaFromUrl, MEDIA_IMPORT_MAX_BYTES } from "#services/media_import";
import SettingsService from "#services/settings_service";
import { toMediaUploadConfig } from "#transformers/media_settings_transformer";

/**
 * **LOCAL DEVELOPMENT ONLY.** The editorial photos of the demo blog (`dev:demo-posts`): article
 * photos from the magazines the posts credit, brought into the shop's media library through the same
 * URL import the admin's «import from URL» uses ({@link importMediaFromUrl}: object storage, WebP and
 * variants). A row remembers its source in `attributes.dev_demo_post.source_url`, so a re-run reuses
 * it instead of downloading again. A photo that cannot be fetched is left out with a warning, and the
 * post falls back to the product photos it had before.
 */

/** Brings one editorial photo into the active shop's media library; `null` when it cannot. */
export type EditorialImporter = (image: EditorialImage, log?: (message: string) => void) => Promise<number | null>;

let importer: EditorialImporter = importEditorialImage;

/** Replaces the importer (tests use one that never touches the network); `null` restores the real one. */
export function setEditorialImporter(next: EditorialImporter | null): void {
    importer = next ?? importEditorialImage;
}

/**
 * Imports every photo (each source URL once, one after another: the lookups and inserts share the
 * seed's transaction connection) and returns the pictures that made it, keyed by source URL. Their
 * alt text is the photo's own.
 */
export async function importEditorialImages(
    images: readonly EditorialImage[],
    log?: (message: string) => void,
): Promise<Map<string, DemoPicture>> {
    const pictures = new Map<string, DemoPicture>();
    for (const image of new Map(images.map((entry) => [entry.url, entry])).values()) {
        const mediaId = await importer(image, log);
        if (mediaId !== null) pictures.set(image.url, { media_id: mediaId, alt: image.alt.slice(0, 200) });
    }
    return pictures;
}

/** The real importer: reuse the row for this source URL, else download and store it. */
async function importEditorialImage(image: EditorialImage, log?: (message: string) => void): Promise<number | null> {
    const existing = await Media.query().whereRaw("attributes->'dev_demo_post'->>'source_url' = ?", [image.url]).first();
    if (existing) return Number(existing.id);
    try {
        const media = toMediaUploadConfig(await new SettingsService().all("media"));
        const saved = await importMediaFromUrl(image.url, {
            maxBytes: MEDIA_IMPORT_MAX_BYTES,
            images: { organizeByDate: media.organizeByDate, variants: media.variants },
        });
        const row = new Media();
        row.kind = saved.kind;
        row.url = saved.url;
        row.mime = saved.mime;
        row.sizeBytes = saved.sizeBytes;
        row.filename = saved.filename;
        row.title = image.alt.slice(0, 250);
        row.alt = image.alt.slice(0, 250);
        row.caption = `${image.caption} (عکس: ${image.credit})`.slice(0, 250);
        row.description = null;
        row.width = saved.width;
        row.height = saved.height;
        row.attributes = {
            ...(Object.keys(saved.variants).length > 0 ? { variants: saved.variants } : {}),
            dev_demo_post: { source_url: image.url, article_url: image.article },
        };
        await row.save();
        return Number(row.id);
    } catch (error) {
        log?.(
            `warning: could not import ${image.url} (${error instanceof Error ? error.message : String(error)}); using product photos`,
        );
        return null;
    }
}
