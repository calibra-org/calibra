/**
 * The product gallery's rules, pure so they are unit-tested: the order of `imageMediaIds` (index 0
 * is the cover the storefront shows), the soft quality checks on each photo, and which versions use
 * which photo. Every order function returns a new array and never duplicates an id.
 */

/** Below this many pixels on the short edge a photo looks soft on a retina product page. */
export const LOW_RES_EDGE = 800;
/** What the card recommends: square, at least this many pixels a side. */
export const RECOMMENDED_EDGE = 1200;
/** A photo whose sides differ by more than this fraction is "not square". */
export const SQUARE_TOLERANCE = 0.03;

/** Move one image from `from` to `to` (zero-based), shifting the ones between. */
export function moveImage(ids: readonly number[], from: number, to: number): number[] {
    if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return [...ids];
    const next = [...ids];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved as number);
    return next;
}

/** Move one image a step earlier (`-1`) or later (`1`); a no-op at the ends. */
export function nudgeImage(ids: readonly number[], id: number, delta: -1 | 1): number[] {
    const from = ids.indexOf(id);
    if (from === -1) return [...ids];
    return moveImage(ids, from, Math.min(ids.length - 1, Math.max(0, from + delta)));
}

/** «تنظیم به‌عنوان تصویر شاخص»: the image goes first, the rest keep their order. */
export function makeCover(ids: readonly number[], id: number): number[] {
    if (!ids.includes(id)) return [...ids];
    return [id, ...ids.filter((value) => value !== id)];
}

/** Several images to the front, in their current relative order (the bulk «انتقال به ابتدا»). */
export function moveToFront(ids: readonly number[], selected: ReadonlySet<number>): number[] {
    return [...ids.filter((id) => selected.has(id)), ...ids.filter((id) => !selected.has(id))];
}

/** Remove images from the product (never from the library). */
export function removeImages(ids: readonly number[], drop: ReadonlySet<number>): number[] {
    return ids.filter((id) => !drop.has(id));
}

/** Append new images at the end, skipping any the gallery already has (and repeats within `additions`). */
export function addImages(ids: readonly number[], additions: readonly number[]): number[] {
    const seen = new Set(ids);
    const next = [...ids];
    for (const id of additions) {
        if (!Number.isFinite(id) || seen.has(id)) continue;
        seen.add(id);
        next.push(id);
    }
    return next;
}

/**
 * Swap one image for another in the same slot (the cover stays the cover). If the replacement was
 * already elsewhere in the gallery, that other copy goes, so an id never appears twice.
 */
export function replaceImage(ids: readonly number[], previous: number, next: number): number[] {
    const at = ids.indexOf(previous);
    if (at === -1 || previous === next) return [...ids];
    return ids.flatMap((id, index) => {
        if (index === at) return [next];
        return id === next ? [] : [id];
    });
}

/**
 * Put back images an undo restores at their old positions. `snapshot` is the order before the
 * removal; images added since stay where they are, after the restored ones.
 */
export function restoreImages(current: readonly number[], snapshot: readonly number[]): number[] {
    const snapshotSet = new Set(snapshot);
    return [...snapshot, ...current.filter((id) => !snapshotSet.has(id))];
}

export interface ImageFacts {
    alt: string | null;
    width: number | null;
    height: number | null;
}

export type ImageIssue = "missingAlt" | "lowRes" | "notSquare";

/** The soft checks, in the order the card lists them. Unknown dimensions raise no size warnings. */
export function imageIssues(facts: ImageFacts | null | undefined): ImageIssue[] {
    if (facts === null || facts === undefined) return [];
    const issues: ImageIssue[] = [];
    if ((facts.alt ?? "").trim().length === 0) issues.push("missingAlt");
    const { width, height } = facts;
    if (width !== null && height !== null && width > 0 && height > 0) {
        if (Math.min(width, height) < LOW_RES_EDGE) issues.push("lowRes");
        if (Math.abs(width - height) / Math.max(width, height) > SQUARE_TOLERANCE) issues.push("notSquare");
    }
    return issues;
}

export interface GallerySummary {
    count: number;
    /** Per issue: how many images have it, and the first one (the chip opens it in the viewer). */
    issues: Partial<Record<ImageIssue, { count: number; firstId: number }>>;
}

/** The counts the card's summary row shows. Images whose facts haven't loaded are skipped. */
export function summarizeGallery(ids: readonly number[], factsOf: (id: number) => ImageFacts | null | undefined): GallerySummary {
    const issues: GallerySummary["issues"] = {};
    for (const id of ids) {
        for (const issue of imageIssues(factsOf(id))) {
            const entry = issues[issue];
            if (entry === undefined) issues[issue] = { count: 1, firstId: id };
            else entry.count += 1;
        }
    }
    return { count: ids.length, issues };
}

/** Which versions show which photo: `media id → version keys`, in version order. */
export function versionsByImage<V extends { key: string; imageMediaId: number | null }>(
    versions: readonly V[],
): Map<number, V[]> {
    const out = new Map<number, V[]>();
    for (const version of versions) {
        if (version.imageMediaId === null) continue;
        const list = out.get(version.imageMediaId);
        if (list === undefined) out.set(version.imageMediaId, [version]);
        else list.push(version);
    }
    return out;
}

/** Selection toggling with Shift-range support: the ids between the anchor and `id` join the set. */
export function toggleSelection(
    ids: readonly number[],
    selected: ReadonlySet<number>,
    id: number,
    anchor: number | null,
    range: boolean,
): Set<number> {
    const next = new Set(selected);
    if (range && anchor !== null && ids.includes(anchor)) {
        const a = ids.indexOf(anchor);
        const b = ids.indexOf(id);
        const [start, end] = a < b ? [a, b] : [b, a];
        for (const value of ids.slice(start, end + 1)) next.add(value);
        return next;
    }
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
}
