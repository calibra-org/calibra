"use client";

import { createContext, useContext } from "react";

/**
 * What the post's block node views ask of the body editor around them: the pickers that live once
 * per editor (the video address dialog, the media picker for a gallery). Node views render through
 * React portals inside `EditorContent`, so they see the body editor's context.
 */
export interface PostBlocksUi {
    /** Opens the video dialog to swap the video of the embed at `pos`. */
    replaceEmbed: (pos: number) => void;
    /** Opens the media picker to add pictures to the gallery at `pos`. */
    addGalleryImages: (pos: number) => void;
}

export const PostBlocksUiContext = createContext<PostBlocksUi | null>(null);

export function usePostBlocksUi(): PostBlocksUi | null {
    return useContext(PostBlocksUiContext);
}
