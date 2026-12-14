"use client";

import {
    CALLOUT_TONES,
    type CalloutTone,
    isOneOf,
    oneOf,
    POST_CALLOUT_MAX_CHILDREN,
    POST_DEFAULTS,
    POST_TEXT_CAPS,
} from "@raayti/composer/post";
import {
    mergeAttributes,
    Node,
    NodeViewContent,
    type ReactNodeViewProps,
    ReactNodeViewRenderer,
    useEditorState,
} from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import { useTranslations } from "next-intl";

import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { AlertOctagon, AlertTriangle, Info, Lightbulb } from "#/icons";
import { cn } from "#/lib/utils";

import { BlockShell, INLINE_FIELD } from "./block-shell";

/** The tone's fill and icon colour (borderless tone callouts, design-system §3). */
export const CALLOUT_TONE_CLASS: Record<CalloutTone, { box: string; icon: string }> = {
    info: { box: "bg-info-subtle", icon: "text-info" },
    tip: { box: "bg-success-subtle", icon: "text-success" },
    warning: { box: "bg-warning-subtle", icon: "text-warning" },
    danger: { box: "bg-danger-subtle", icon: "text-danger" },
};

const TONE_ICON = { info: Info, tip: Lightbulb, warning: AlertTriangle, danger: AlertOctagon } as const;

/**
 * A callout (`نکته` / `هشدار` box): a tone and an optional title around paragraphs and lists (at
 * most {@link POST_CALLOUT_MAX_CHILDREN}). A top-level block. Its HTML form (`<aside data-callout
 * data-tone>`) exists only for copy and paste inside the editor; the post is stored as JSON.
 */
export const Callout = Node.create({
    name: "callout",
    group: "topBlock",
    content: `block{1,${POST_CALLOUT_MAX_CHILDREN}}`,
    defining: true,

    addAttributes() {
        return {
            tone: {
                default: POST_DEFAULTS.calloutTone,
                parseHTML: (element: HTMLElement) => {
                    const value = element.getAttribute("data-tone");
                    return oneOf(CALLOUT_TONES, value, POST_DEFAULTS.calloutTone);
                },
            },
            title: {
                default: "",
                parseHTML: (element: HTMLElement) => element.getAttribute("data-title") ?? "",
            },
        };
    },

    parseHTML() {
        return [{ tag: "aside[data-callout]" }];
    },

    renderHTML({ node, HTMLAttributes }) {
        const { tone, title } = node.attrs as { tone: CalloutTone; title: string };
        return [
            "aside",
            mergeAttributes(HTMLAttributes, { "data-callout": "", "data-tone": tone, "data-title": title || null }),
            0,
        ];
    },

    addNodeView() {
        return ReactNodeViewRenderer(CalloutView);
    },
});

/**
 * Puts the current paragraph (or list) in a callout of `tone`; where that cannot wrap (a heading,
 * an atom selected) a new callout with an empty paragraph is inserted instead.
 */
export function insertCallout(editor: Editor, tone: CalloutTone = POST_DEFAULTS.calloutTone): boolean {
    if (editor.chain().focus().wrapIn("callout", { tone }).run()) return true;
    return editor
        .chain()
        .focus()
        .insertContent({ type: "callout", attrs: { tone }, content: [{ type: "paragraph" }] })
        .run();
}

/** Whether the selection sits inside the node at `pos` (the caret in a callout's text). */
export function useSelectionInside(editor: Editor, getPos: () => number | undefined, size: number): boolean {
    return (
        useEditorState({
            editor,
            selector: ({ editor: instance }) => {
                const pos = getPos();
                if (typeof pos !== "number" || !instance.isFocused) return false;
                const { from, to } = instance.state.selection;
                return from > pos && to < pos + size;
            },
        }) ?? false
    );
}

function CalloutView({ node, updateAttributes, editor, getPos }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor.blocks.callout");
    const { tone, title } = node.attrs as { tone: CalloutTone; title: string };
    const Icon = TONE_ICON[tone];
    const editable = editor.isEditable;
    const inside = useSelectionInside(editor, getPos, node.nodeSize);
    return (
        <BlockShell
            as="aside"
            data={{ "data-tone": tone }}
            selected={false}
            active={inside}
            editable={editable}
            label={t("label")}
            className={cn("px-4 py-3", CALLOUT_TONE_CLASS[tone].box)}
        >
            <div contentEditable={false} className="flex items-center gap-2 pb-1">
                <Icon aria-hidden="true" className={cn("size-4 shrink-0", CALLOUT_TONE_CLASS[tone].icon)} />
                {(title !== "" || editable) && (
                    <input
                        type="text"
                        dir="auto"
                        value={title}
                        readOnly={!editable}
                        maxLength={POST_TEXT_CAPS.calloutTitle}
                        placeholder={t("titlePlaceholder")}
                        aria-label={t("title")}
                        onChange={(event) => updateAttributes({ title: event.target.value })}
                        className={cn(INLINE_FIELD, "h-7 font-semibold text-body placeholder:font-normal")}
                    />
                )}
                {editable && (
                    <div className="hidden shrink-0 group-data-[active]/block:block">
                        <SegmentedControl
                            aria-label={t("tone")}
                            value={tone}
                            onValueChange={(value: string) => {
                                if (isOneOf(CALLOUT_TONES, value)) updateAttributes({ tone: value });
                            }}
                        >
                            {CALLOUT_TONES.map((value) => {
                                const ToneIcon = TONE_ICON[value];
                                return (
                                    <SegmentedControlItem key={value} value={value}>
                                        <ToneIcon aria-hidden="true" className={CALLOUT_TONE_CLASS[value].icon} />
                                        {t(`tones.${value}`)}
                                    </SegmentedControlItem>
                                );
                            })}
                        </SegmentedControl>
                    </div>
                )}
            </div>
            <NodeViewContent className="[&>:first-child]:mt-0 [&>:last-child]:mb-0" />
        </BlockShell>
    );
}
