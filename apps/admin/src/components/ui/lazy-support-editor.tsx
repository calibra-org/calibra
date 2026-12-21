"use client";

import { useLazyModule } from "@raayti/panel-kit/lazy-module";

import type { SupportEditorProps } from "#/components/ui/rich-text/support/support-editor";
import { cn } from "#/lib/utils";

const loadSupportEditor = () => import("#/components/ui/rich-text/support/support-editor");

/** Must match `SUPPORT_EDITOR_MIN_HEIGHT` in the editor (kept here so tiptap stays out of this chunk). */
const MIN_HEIGHT = { large: "min-h-48", compact: "min-h-24" } as const;

/**
 * The support editor's box before tiptap arrives: the same border and fill, the 40px toolbar row
 * (with the host's own end slot, so its buttons are usable at once) and the text area's height,
 * so nothing moves when the real editor mounts.
 */
function SupportEditorPlaceholder({
    size = "large",
    toolbarEnd,
    footer,
}: Pick<SupportEditorProps, "size" | "toolbarEnd" | "footer">) {
    return (
        <div className="flex flex-col rounded-md border border-input bg-field" aria-busy="true">
            <div className="flex h-10 items-center border-border-subtle border-b px-1.5">
                {toolbarEnd ? (
                    <div className="ms-auto flex shrink-0 items-center gap-1 border-border-subtle border-s ps-1">
                        {toolbarEnd}
                    </div>
                ) : null}
            </div>
            <div className={cn(MIN_HEIGHT[size], "px-4 py-3")} />
            {footer ? <div className="border-border-subtle border-t px-3 py-2">{footer}</div> : null}
        </div>
    );
}

/**
 * {@link SupportEditor} split out of the support pages' chunk: tiptap and ProseMirror download beside
 * hydration, never in the page's first load (`raayti/panel-heavy-lazy-boundary`).
 */
export function LazySupportEditor(props: SupportEditorProps) {
    const editorModule = useLazyModule(loadSupportEditor);
    if (editorModule === undefined)
        return <SupportEditorPlaceholder size={props.size} toolbarEnd={props.toolbarEnd} footer={props.footer} />;
    const { SupportEditor } = editorModule;
    return <SupportEditor {...props} />;
}

export type { SupportEditorHandle, SupportEditorProps } from "#/components/ui/rich-text/support/support-editor";
