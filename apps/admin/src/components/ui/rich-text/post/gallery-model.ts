import {
    GALLERY_COLUMNS,
    GALLERY_LAYOUTS,
    type GalleryColumns,
    type GalleryLayout,
    POST_DEFAULTS,
    POST_GALLERY_MIN_ITEMS,
    POST_MAX_GALLERY_ITEMS,
    POST_TEXT_CAPS,
    type PostGalleryItem,
} from "./post-model";

/**
 * The gallery block's pure rules: reading its attributes (from the stored JSON or a copied
 * `data-*` element), the item list's reducer behind the node view (add from the media picker, drag
 * to reorder, remove, alt / caption), and what keeps it from being saved. No tiptap import.
 */

/** One picture of the gallery as the editor keeps it (`caption` is `""` when there is none). */
export interface GalleryItem {
    media_id: number;
    alt: string;
    caption: string;
}

/** What a media-picker row gives an item. */
export interface GalleryMediaPick {
    id: number;
    alt?: string | null;
    caption?: string | null;
}

function isPositiveId(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/**
 * A single-line text cut to `max` characters. Alt text and captions are one line on the server
 * (a line break is refused), but a library caption or the caption textarea can hold several, so
 * each break becomes a space.
 */
function cut(value: unknown, max: number): string {
    if (typeof value !== "string") return "";
    return Array.from(value.replace(/\s*[\r\n\u2028\u2029]+\s*/g, " "))
        .slice(0, max)
        .join("");
}

/**
 * The items of a raw `items` attribute: each needs a positive `media_id` (others are dropped), a
 * file shows once (the first wins), alt and caption are strings cut to their caps, and the list
 * stops at {@link POST_MAX_GALLERY_ITEMS}.
 */
export function readGalleryItems(raw: unknown): GalleryItem[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<number>();
    const items: GalleryItem[] = [];
    for (const entry of raw) {
        if (items.length === POST_MAX_GALLERY_ITEMS) break;
        if (typeof entry !== "object" || entry === null) continue;
        const record = entry as Record<string, unknown>;
        if (!isPositiveId(record.media_id) || seen.has(record.media_id)) continue;
        seen.add(record.media_id);
        items.push({
            media_id: record.media_id,
            alt: cut(record.alt, POST_TEXT_CAPS.alt),
            caption: cut(record.caption, POST_TEXT_CAPS.caption),
        });
    }
    return items;
}

export function readGalleryLayout(raw: unknown): GalleryLayout {
    return (GALLERY_LAYOUTS as readonly unknown[]).includes(raw) ? (raw as GalleryLayout) : POST_DEFAULTS.galleryLayout;
}

/** Columns from a number or a copied `data-columns` string; the default for anything else. */
export function readGalleryColumns(raw: unknown): GalleryColumns {
    const value = typeof raw === "string" ? Number(raw) : raw;
    return (GALLERY_COLUMNS as readonly unknown[]).includes(value) ? (value as GalleryColumns) : POST_DEFAULTS.galleryColumns;
}

/** `items` read from a copied element's `data-items` JSON. */
export function parseGalleryItemsData(data: string | null): GalleryItem[] {
    if (data === null) return [];
    try {
        return readGalleryItems(JSON.parse(data));
    } catch {
        return [];
    }
}

export type GalleryAction =
    | { type: "add"; media: readonly GalleryMediaPick[] }
    | { type: "reorder"; ids: readonly number[] }
    | { type: "remove"; mediaId: number }
    | { type: "update"; mediaId: number; patch: Partial<Pick<GalleryItem, "alt" | "caption">> };

/**
 * The gallery's item list after one edit:
 * - `add` appends the picked files in their pick order, skipping ones already in the gallery,
 *   up to {@link POST_MAX_GALLERY_ITEMS}; a file's library alt text and caption seed the item.
 * - `reorder` takes the full id list a drag produced; ids it does not know are ignored and items it
 *   leaves out keep their place at the end, so a stale drop never loses a picture.
 * - `remove` takes one out (the gallery may drop below its minimum; it is then not saved until
 *   one is added, see {@link galleryProblem}).
 * - `update` sets alt / caption, cut to their caps.
 *
 * Returns the same array when nothing changed.
 */
export function galleryReducer(items: readonly GalleryItem[], action: GalleryAction): readonly GalleryItem[] {
    switch (action.type) {
        case "add": {
            const seen = new Set(items.map((item) => item.media_id));
            const next = [...items];
            for (const media of action.media) {
                if (next.length === POST_MAX_GALLERY_ITEMS) break;
                if (!isPositiveId(media.id) || seen.has(media.id)) continue;
                seen.add(media.id);
                next.push({
                    media_id: media.id,
                    alt: cut(media.alt ?? "", POST_TEXT_CAPS.alt),
                    caption: cut(media.caption ?? "", POST_TEXT_CAPS.caption),
                });
            }
            return next.length === items.length ? items : next;
        }
        case "reorder": {
            const byId = new Map(items.map((item) => [item.media_id, item]));
            const ordered: GalleryItem[] = [];
            for (const id of action.ids) {
                const item = byId.get(id);
                if (item === undefined) continue;
                ordered.push(item);
                byId.delete(id);
            }
            const next = [...ordered, ...items.filter((item) => byId.has(item.media_id))];
            return next.every((item, index) => item === items[index]) ? items : next;
        }
        case "remove": {
            const next = items.filter((item) => item.media_id !== action.mediaId);
            return next.length === items.length ? items : next;
        }
        case "update": {
            let changed = false;
            const next = items.map((item) => {
                if (item.media_id !== action.mediaId) return item;
                const updated = {
                    ...item,
                    ...(action.patch.alt === undefined ? {} : { alt: cut(action.patch.alt, POST_TEXT_CAPS.alt) }),
                    ...(action.patch.caption === undefined ? {} : { caption: cut(action.patch.caption, POST_TEXT_CAPS.caption) }),
                };
                if (updated.alt === item.alt && updated.caption === item.caption) return item;
                changed = true;
                return updated;
            });
            return changed ? next : items;
        }
    }
}

/**
 * Why the gallery cannot be saved as it is: fewer than {@link POST_GALLERY_MIN_ITEMS} pictures
 * (`stripEditorOnly` leaves such a gallery out of the stored post, the server refuses it).
 * `null` when it can.
 */
export function galleryProblem(items: readonly GalleryItem[]): "tooFew" | null {
    return items.length < POST_GALLERY_MIN_ITEMS ? "tooFew" : null;
}

/** How many pictures still need alt text (it never blocks saving; the chip and publish warnings show it). */
export function galleryMissingAlt(items: readonly GalleryItem[]): number {
    return items.filter((item) => item.alt.trim() === "").length;
}

/** The stored items: alt always (it may be empty in a draft), caption only when there is one. */
export function storedGalleryItems(items: readonly GalleryItem[]): PostGalleryItem[] {
    return items.map((item) =>
        item.caption.trim() === ""
            ? { media_id: item.media_id, alt: item.alt }
            : { media_id: item.media_id, alt: item.alt, caption: item.caption },
    );
}
