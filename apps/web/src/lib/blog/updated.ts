/** How long after publishing a content edit must land to count as an update a reader is told about. */
export const UPDATE_NOTICE_MS = 24 * 60 * 60 * 1000;

/**
 * The date to show as «به‌روز شده», or `null`: only when the content changed more than a day after
 * the post went out (a typo fixed the same afternoon is not news). Unparsable dates show nothing.
 */
export function meaningfulUpdate(publishedAt: string, contentUpdatedAt: string | null | undefined): string | null {
    if (!contentUpdatedAt) return null;
    const published = Date.parse(publishedAt);
    const updated = Date.parse(contentUpdatedAt);
    if (!Number.isFinite(published) || !Number.isFinite(updated)) return null;
    return updated - published > UPDATE_NOTICE_MS ? contentUpdatedAt : null;
}
