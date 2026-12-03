import type { ComposerStatus } from "#/lib/queries/composer";

/**
 * Pure rules of the Shop design page (unit-tested): the address the preview frame shows, the shop's
 * monogram when it has no logo, and what the status card says about the draft.
 */

/** The storefront's host for the preview's address bar (`volta.ir`), or `null` without a valid URL. */
export function shopHost(storefrontUrl: string | null | undefined): string | null {
    if (!storefrontUrl) return null;
    try {
        return new URL(storefrontUrl).host;
    } catch {
        return null;
    }
}

/** The first letter of the shop's name (a whole grapheme, so «آ» or an emoji stays intact). */
export function monogram(name: string): string {
    const trimmed = name.trim();
    if (!trimmed) return "";
    const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
    const first = segmenter ? segmenter.segment(trimmed)[Symbol.iterator]().next().value?.segment : Array.from(trimmed)[0];
    return (first ?? "").toLocaleUpperCase();
}

/**
 * The draft's state, in the order the owner cares about: nothing ever saved (`pristine`), changes
 * shoppers do not see yet (`unpublished`), or a draft equal to what is live (`in-sync`).
 */
export type DraftState = "pristine" | "unpublished" | "in-sync";

export function draftState(status: Pick<ComposerStatus, "has_unpublished_changes" | "draft_updated_at">): DraftState {
    if (status.has_unpublished_changes) return "unpublished";
    if (status.draft_updated_at === null) return "pristine";
    return "in-sync";
}

/** How many published versions are not in the status card's short list. */
export function olderVersionCount(status: Pick<ComposerStatus, "version_count" | "recent_versions">): number {
    return Math.max(0, status.version_count - status.recent_versions.length);
}
