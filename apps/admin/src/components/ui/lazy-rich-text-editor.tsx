"use client";

import { lazyComponent } from "@raayti/panel-kit/lazy-module";

import type { RichTextEditorProps } from "#/components/ui/rich-text-editor";

/**
 * The editor's frame before tiptap arrives: the same bordered box, a toolbar row of the same
 * height (24px buttons in a `py-1` strip) and the default `min-h-44` body, so nothing moves when
 * the real editor mounts in its place.
 */
function RichTextEditorPlaceholder() {
    return (
        <div className="rounded-md border border-border bg-card dark:border-input dark:bg-field" aria-busy="true">
            <div className="flex h-[33px] items-center border-border border-b px-1 py-1" />
            <div className="min-h-44 px-3 py-2" />
        </div>
    );
}

/**
 * {@link RichTextEditor} split out of the page chunk. tiptap + ProseMirror + DOMPurify are about
 * 160 KB gzipped, the largest part of the product editor's first load; as a separate chunk they
 * download beside hydration instead of inside it. Client-only: tiptap renders nothing on the
 * server anyway (`immediatelyRender: false`). `lazyComponent`, not `next/dynamic`: nothing
 * suspends, so the editor is not held back by React's fallback-reveal throttle.
 */
export const LazyRichTextEditor = lazyComponent<RichTextEditorProps>(
    () => import("#/components/ui/rich-text-editor").then((m) => m.RichTextEditor),
    RichTextEditorPlaceholder,
);
