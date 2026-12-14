"use client";

import { lazyComponent } from "@raayti/panel-kit/lazy-module";
import { memo } from "react";

import type { PostBodyEditorProps } from "#/components/ui/rich-text/post/post-body-editor";

/**
 * The post body before tiptap arrives: the body is the page's document, with no box around it (the
 * screen draws the toolbar's bar and the title), so the placeholder only holds the text's room.
 */
function PostBodyEditorPlaceholder() {
    return <div className="min-h-48" aria-busy="true" />;
}

/**
 * {@link PostBodyEditor} behind a lazy boundary, like `LazyRichTextEditor`: tiptap, ProseMirror and
 * the post's node views download beside hydration, never in the editor screen's first load (the
 * route's perf budget forbids `ProseMirror` there). This file imports only types from the editor.
 * Memoised: the editor screen re-renders as the title or the save state changes, and the body
 * editor's props stay the same through all of it.
 */
export const LazyPostBodyEditor = memo(
    lazyComponent<PostBodyEditorProps>(
        () => import("#/components/ui/rich-text/post/post-body-editor").then((m) => m.PostBodyEditor),
        PostBodyEditorPlaceholder,
    ),
);
