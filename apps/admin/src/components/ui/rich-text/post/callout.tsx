"use client";

import {
    mergeAttributes,
    Node,
    NodeViewContent,
    NodeViewWrapper,
    type ReactNodeViewProps,
    ReactNodeViewRenderer,
} from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import { useTranslations } from "next-intl";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { AlertOctagon, AlertTriangle, Info, Lightbulb } from "#/icons";
import { cn } from "#/lib/utils";

import { CALLOUT_TONES, type CalloutTone, POST_CALLOUT_MAX_CHILDREN, POST_DEFAULTS, POST_TEXT_CAPS } from "./post-model";

function isTone(value: unknown): value is CalloutTone {
    return typeof value === "string" && (CALLOUT_TONES as readonly string[]).includes(value);
}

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
                    return isTone(value) ? value : POST_DEFAULTS.calloutTone;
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

function CalloutView({ node, updateAttributes, editor }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor.blocks.callout");
    const { tone, title } = node.attrs as { tone: CalloutTone; title: string };
    const Icon = TONE_ICON[tone];
    const editable = editor.isEditable;
    return (
        <NodeViewWrapper as="aside" data-tone={tone} className={cn("my-3 rounded-md px-3 py-2", CALLOUT_TONE_CLASS[tone].box)}>
            <div contentEditable={false} className="flex items-center gap-2 pb-1">
                <Icon aria-hidden="true" className={cn("size-4 shrink-0", CALLOUT_TONE_CLASS[tone].icon)} />
                <Select
                    value={tone}
                    disabled={!editable}
                    onValueChange={(value) => {
                        if (isTone(value)) updateAttributes({ tone: value });
                    }}
                >
                    <SelectTrigger
                        aria-label={t("tone")}
                        className="h-7 w-auto min-w-24 border-transparent bg-transparent px-2 hover:border-transparent hover:bg-accent dark:bg-transparent"
                    >
                        <SelectValue>{(value: CalloutTone) => t(`tones.${value}`)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {CALLOUT_TONES.map((value) => (
                            <SelectItem key={value} value={value}>
                                {t(`tones.${value}`)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <input
                    type="text"
                    value={title}
                    readOnly={!editable}
                    maxLength={POST_TEXT_CAPS.calloutTitle}
                    placeholder={t("titlePlaceholder")}
                    aria-label={t("title")}
                    onChange={(event) => updateAttributes({ title: event.target.value })}
                    className="h-7 min-w-0 flex-1 rounded-md bg-transparent px-1 font-semibold text-body outline-none placeholder:font-normal placeholder:text-faint focus-visible:ring-2 focus-visible:ring-ring"
                />
            </div>
            <NodeViewContent className="[&>:first-child]:mt-0 [&>:last-child]:mb-0" />
        </NodeViewWrapper>
    );
}
