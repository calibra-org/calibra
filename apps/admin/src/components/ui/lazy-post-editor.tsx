"use client";

import { lazyComponent } from "@raayti/panel-kit/lazy-module";
import { memo } from "react";

import type { PostBodyEditorProps } from "#/components/ui/rich-text/post/post-body-editor";

/**
 * The post editor's frame before tiptap arrives: the bordered box, the toolbar row (28px `sm`
 * buttons in a `py-1` strip plus its rule), the default `min-h-96` body and the count footer, so
 * nothing moves when the real editor mounts in its place.
 */
function PostBodyEditorPlaceholder() {
    return (
        <div className="rounded-md border border-border bg-card dark:border-input dark:bg-field" aria-busy="true">
            <div className="h-[37px] border-border border-b" />
            <div className="min-h-96 px-4 py-3" />
            <div className="h-[33px] border-border-subtle border-t" />
        </div>
    );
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
