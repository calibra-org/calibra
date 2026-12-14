"use client";

import { readLink } from "@raayti/links";
import { mergeAttributes, Node, NodeViewWrapper, type ReactNodeViewProps, ReactNodeViewRenderer } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { LinkPicker } from "#/components/link-picker";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { MousePointerClick } from "#/icons";
import { cn } from "#/lib/utils";

import {
    BUTTON_ALIGNS,
    BUTTON_VARIANTS,
    type ButtonAlign,
    type ButtonVariant,
    POST_DEFAULTS,
    POST_TEXT_CAPS,
} from "./post-model";

function oneOf<T extends string>(values: readonly T[], value: unknown, fallback: T): T {
    return typeof value === "string" && (values as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** How the preview places the button in the column (logical, so `start` is the right in Persian). */
const ALIGN_CLASS: Record<ButtonAlign, string> = { start: "justify-start", center: "justify-center", end: "justify-end" };

/**
 * A call-to-action button: a label, a structured link (anything the shop link picker offers, or an
 * address), a variant and its place in the column. An atom edited in its own controls. A button
 * missing its label or link is kept in the draft and renders nothing on the storefront. A
 * top-level block.
 */
export const ButtonBlock = Node.create({
    name: "button",
    group: "topBlock",
    atom: true,
    selectable: true,
    draggable: true,

    addAttributes() {
        return {
            label: { default: "", parseHTML: (element: HTMLElement) => element.getAttribute("data-label") ?? "" },
            link: {
                default: null,
                parseHTML: (element: HTMLElement) => {
                    try {
                        return readLink(JSON.parse(element.getAttribute("data-link") ?? "null"));
                    } catch {
                        return null;
                    }
                },
            },
            variant: {
                default: POST_DEFAULTS.buttonVariant,
                parseHTML: (element: HTMLElement) =>
                    oneOf(BUTTON_VARIANTS, element.getAttribute("data-variant"), POST_DEFAULTS.buttonVariant),
            },
            align: {
                default: POST_DEFAULTS.buttonAlign,
                parseHTML: (element: HTMLElement) =>
                    oneOf(BUTTON_ALIGNS, element.getAttribute("data-align"), POST_DEFAULTS.buttonAlign),
            },
        };
    },

    parseHTML() {
        return [{ tag: "div[data-post-button]" }];
    },

    renderHTML({ node, HTMLAttributes }) {
        const { label, link, variant, align } = node.attrs as {
            label: string;
            link: unknown;
            variant: ButtonVariant;
            align: ButtonAlign;
        };
        return [
            "div",
            mergeAttributes(HTMLAttributes, {
                "data-post-button": "",
                "data-label": label,
                "data-link": link === null ? null : JSON.stringify(link),
                "data-variant": variant,
                "data-align": align,
            }),
        ];
    },

    addNodeView() {
        return ReactNodeViewRenderer(ButtonView);
    },
});

/** Inserts an empty button at the selection; its label field takes the focus. */
export function insertButton(editor: Editor): boolean {
    return editor.chain().focus().insertContent({ type: "button" }).run();
}

function ButtonView({ node, updateAttributes, editor, selected }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor.blocks.button");
    const ids = { label: useId(), link: useId() };
    const label = node.attrs.label as string;
    const link = readLink(node.attrs.link);
    const variant = oneOf(BUTTON_VARIANTS, node.attrs.variant, POST_DEFAULTS.buttonVariant);
    const align = oneOf(BUTTON_ALIGNS, node.attrs.align, POST_DEFAULTS.buttonAlign);
    const editable = editor.isEditable;
    return (
        <NodeViewWrapper
            className={cn(
                "my-3 flex flex-col gap-2 rounded-md border border-border bg-inset p-3",
                selected && "outline-2 outline-selected-edge outline-offset-2",
            )}
        >
            <div contentEditable={false} data-drag-handle="" className={cn("flex", ALIGN_CLASS[align])}>
                <span
                    className={cn(
                        "inline-flex h-9 max-w-full items-center gap-2 truncate rounded-md px-4 font-medium text-ui",
                        variant === "primary"
                            ? "bg-primary text-primary-foreground"
                            : "border border-border bg-card text-foreground",
                        label.trim() === "" && "opacity-60",
                    )}
                >
                    <MousePointerClick aria-hidden="true" className="size-4 shrink-0" />
                    {label.trim() === "" ? t("textPlaceholder") : label}
                </span>
            </div>
            <div contentEditable={false} className="grid gap-2 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                    <label htmlFor={ids.label} className="font-medium text-meta">
                        {t("text")}
                    </label>
                    <input
                        id={ids.label}
                        type="text"
                        value={label}
                        readOnly={!editable}
                        maxLength={POST_TEXT_CAPS.buttonLabel}
                        placeholder={t("textPlaceholder")}
                        onChange={(event) => updateAttributes({ label: event.target.value })}
                        className="h-9 rounded-md border border-input bg-field px-3 text-ui outline-none placeholder:text-faint focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-focus-halo"
                    />
                </div>
                <div className="flex flex-col gap-1">
                    <label htmlFor={ids.link} className="font-medium text-meta">
                        {t("link")}
                    </label>
                    <LinkPicker
                        id={ids.link}
                        value={link}
                        disabled={!editable}
                        onChange={(next) => updateAttributes({ link: next })}
                    />
                </div>
            </div>
            <div contentEditable={false} className="flex flex-wrap items-center gap-2">
                <SegmentedControl
                    aria-label={t("variant")}
                    value={variant}
                    disabled={!editable}
                    onValueChange={(next: ButtonVariant) => updateAttributes({ variant: next })}
                >
                    <SegmentedControlItem value="primary">{t("primary")}</SegmentedControlItem>
                    <SegmentedControlItem value="secondary">{t("secondary")}</SegmentedControlItem>
                </SegmentedControl>
                <SegmentedControl
                    aria-label={t("align")}
                    value={align}
                    disabled={!editable}
                    onValueChange={(next: ButtonAlign) => updateAttributes({ align: next })}
                >
                    <SegmentedControlItem value="start">{t("alignStart")}</SegmentedControlItem>
                    <SegmentedControlItem value="center">{t("alignCenter")}</SegmentedControlItem>
                    <SegmentedControlItem value="end">{t("alignEnd")}</SegmentedControlItem>
                </SegmentedControl>
            </div>
        </NodeViewWrapper>
    );
}
