import type { AdminMedia } from "#/lib/types";

/**
 * Pure rules of the media sheet (`media-details-modal.tsx`), kept free of React and navigation so
 * they are unit-tested on their own (`media-details-modal.test.ts`).
 */

/** The editable library fields; an empty field clears the stored value. */
export type MediaPatch = { title?: string | null; alt?: string | null; caption?: string | null; description?: string | null };

export const MEDIA_FIELDS = ["alt", "title", "caption", "description"] as const;
export type MediaField = (typeof MEDIA_FIELDS)[number];

/** The PATCH for the fields that differ from the row (an emptied field sends `null`). */
export function mediaPatch(row: Pick<AdminMedia, MediaField>, draft: Record<MediaField, string>): MediaPatch {
    const patch: MediaPatch = {};
    for (const field of MEDIA_FIELDS) {
        const next = draft[field];
        if (next !== (row[field] ?? "")) patch[field] = next.trim().length === 0 ? null : next;
    }
    return patch;
}

/**
 * Which way a key steps through the list, or `null`. J / ↓ and the inline-end arrow go to the next
 * item; K / ↑ and the inline-start arrow to the previous one (→ is "previous" in RTL).
 */
export function stepForKey(key: string, rtl: boolean): -1 | 1 | null {
    if (key === "j" || key === "ArrowDown") return 1;
    if (key === "k" || key === "ArrowUp") return -1;
    if (key === "ArrowLeft") return rtl ? 1 : -1;
    if (key === "ArrowRight") return rtl ? -1 : 1;
    return null;
}
