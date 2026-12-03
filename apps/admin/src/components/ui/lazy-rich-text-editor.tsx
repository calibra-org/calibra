"use client";

import { lazyComponent } from "@raayti/panel-kit/lazy-module";

import type { RichTextEditorProps } from "#/components/ui/rich-text-editor";

/**
 * The editor's frame before tiptap arrives: the same bordered box, a toolbar row of the same height
 * (28px `sm` buttons in a `py-1` strip plus its rule), the default `min-h-44` body and the count
 * footer, so nothing moves when the real editor mounts in its place.
 */
function RichTextEditorPlaceholder() {
    return (
        <div className="rounded-md border border-border bg-card dark:border-input dark:bg-field" aria-busy="true">
            <div className="h-[37px] border-border border-b" />
            <div className="min-h-44 px-4 py-3" />
            <div className="h-[33px] border-border-subtle border-t" />
        </div>
    );
}

/**
 * {@link RichTextEditor} split out of the page chunk. tiptap + ProseMirror + DOMPurify (and the
 * editor's tables, images and menus) are the largest part of the product editor's first load; as
 * a separate chunk they download beside hydration instead of inside it. Client-only: tiptap renders
 * nothing on the server anyway (`immediatelyRender: false`). `lazyComponent`, not `next/dynamic`:
 * nothing suspends, so the editor is not held back by React's fallback-reveal throttle.
 */
export const LazyRichTextEditor = lazyComponent<RichTextEditorProps>(
    () => import("#/components/ui/rich-text-editor").then((m) => m.RichTextEditor),
    RichTextEditorPlaceholder,
);
