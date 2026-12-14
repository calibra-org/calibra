"use client";

import { createContext, useContext } from "react";

/**
 * What the image node view asks of the editor around it. Node views render through React portals
 * inside `EditorContent`, so they see the editor component's context.
 */
export interface RichTextUi {
    /** Opens the alt / caption dialog for the image at `pos`. */
    editImage: (pos: number) => void;
    /**
     * The address to show for an image node whose `src` is empty: the post stores only a
     * `media_id` and resolves it from the media library. `null` while it loads (or when it is gone).
     */
    imageSrc?: (attrs: Record<string, unknown>) => string | null;
}

export const RichTextUiContext = createContext<RichTextUi | null>(null);

export function useRichTextUi(): RichTextUi | null {
    return useContext(RichTextUiContext);
}
