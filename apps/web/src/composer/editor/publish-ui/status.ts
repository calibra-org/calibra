import type { SaveState } from "../state/store";

/** The autosave pill's state (pure; `save-status.tsx` renders it). */
export type Status = "saving" | "error" | "unpublished" | "siteUnpublished" | "published" | "hidden" | "readOnly";

/**
 * On a content page, "everything is published" must hold for the whole view: the page body AND the
 * site-wide part (theme, footer) it shows. A page published alone while the footer still has
 * unpublished edits says so, and a published page that is hidden from the store says that instead.
 */
export function saveStatus(
    saveState: SaveState,
    hasUnpublished: boolean,
    writable: boolean,
    page: { designHasUnpublished: boolean; hidden: boolean } | null = null,
): Status {
    if (!writable) return "readOnly";
    if (saveState === "saving" || saveState === "dirty") return "saving";
    if (saveState === "error") return "error";
    if (hasUnpublished) return "unpublished";
    if (page?.designHasUnpublished) return "siteUnpublished";
    if (page?.hidden) return "hidden";
    return "published";
}
