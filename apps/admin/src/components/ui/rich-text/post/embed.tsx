"use client";

import type { Node as PmNode } from "@tiptap/pm/model";
import { mergeAttributes, Node, NodeViewWrapper, type ReactNodeViewProps, ReactNodeViewRenderer } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { Button } from "#/components/ui/button";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { ExternalLink, Play, RefreshCw } from "#/icons";
import { cn } from "#/lib/utils";

import { usePostBlocksUi } from "./blocks-ui";
import {
    type EmbedTarget,
    embedPageUrl,
    embedThumb,
    formatEmbedStart,
    isEmbedProvider,
    parseEmbedStart,
    readEmbedAttrs,
} from "./embed-url";
import { linkFromAddress } from "./link";
import { POST_TEXT_CAPS } from "./post-model";

/** The embed's editor attributes (`caption` is `""` when there is none, `start` `null`). */
export interface EmbedAttrs {
    provider: EmbedTarget["provider"] | null;
    id: string | null;
    caption: string;
    start: number | null;
}

/**
 * A video from Aparat or YouTube («ویدیو»): an atom that stores only the provider, the video id, an
 * optional caption and a YouTube start time. The editor shows a facade (YouTube's thumbnail, or a
 * plain box with the provider's mark) and never loads a player; the storefront loads one on click.
 * Inserted from its dialog or by pasting a bare video address on an empty line. A top-level block.
 */
export const Embed = Node.create({
    name: "embed",
    group: "topBlock",
    atom: true,
    selectable: true,
    draggable: true,

    addAttributes() {
        return {
            provider: {
                default: null,
                parseHTML: (element: HTMLElement) => {
                    const value = element.getAttribute("data-provider");
                    return isEmbedProvider(value) ? value : null;
                },
            },
            id: { default: null, parseHTML: (element: HTMLElement) => element.getAttribute("data-id") },
            caption: { default: "", parseHTML: (element: HTMLElement) => element.getAttribute("data-caption") ?? "" },
            start: {
                default: null,
                parseHTML: (element: HTMLElement) => {
                    const value = Number(element.getAttribute("data-start"));
                    return Number.isInteger(value) && value > 0 ? value : null;
                },
            },
        };
    },

    parseHTML() {
        return [{ tag: "div[data-post-embed]" }];
    },

    renderHTML({ node, HTMLAttributes }) {
        const { provider, id, caption, start } = node.attrs as EmbedAttrs;
        return [
            "div",
            mergeAttributes(HTMLAttributes, {
                "data-post-embed": "",
                "data-provider": provider,
                "data-id": id,
                "data-caption": caption || null,
                "data-start": start === null ? null : String(start),
            }),
        ];
    },

    addNodeView() {
        return ReactNodeViewRenderer(EmbedView);
    },
});

function embedAttrs(target: EmbedTarget): EmbedAttrs {
    return { provider: target.provider, id: target.id, caption: "", start: target.start ?? null };
}

/** Inserts a video block for `target` at the selection (an empty line is replaced). */
export function insertEmbed(editor: Editor, target: EmbedTarget): boolean {
    return editor
        .chain()
        .focus()
        .insertContent({ type: "embed", attrs: embedAttrs(target) })
        .run();
}

/** Points the embed at `pos` to another video (its caption stays; the start time follows the new address). */
export function replaceEmbed(editor: Editor, pos: number, target: EmbedTarget): boolean {
    const node = editor.state.doc.nodeAt(pos);
    if (node?.type.name !== "embed") return false;
    return editor
        .chain()
        .focus()
        .command(({ tr }) => {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...embedAttrs(target), caption: node.attrs.caption });
            return true;
        })
        .run();
}

/**
 * Turns the embed at `pos` back into the address it was pasted from, as a linked line
 * («به‌صورت پیوند بماند»). `false` when that node is no longer an embed.
 */
export function embedToLink(editor: Editor, pos: number, url: string): boolean {
    const { state } = editor;
    const node: PmNode | null = state.doc.nodeAt(pos);
    const { paragraph, text } = { paragraph: state.schema.nodes.paragraph, text: url.trim() };
    if (node?.type.name !== "embed" || paragraph === undefined || text === "") return false;
    const link = linkFromAddress(text);
    const mark = link === null ? null : state.schema.marks.link?.create({ link, href: text });
    const line = paragraph.create(null, state.schema.text(text, mark ? [mark] : []));
    editor.view.dispatch(state.tr.replaceWith(pos, pos + node.nodeSize, line));
    return true;
}

function EmbedView({ node, updateAttributes, editor, selected, getPos }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor.blocks.embed");
    const ui = usePostBlocksUi();
    const ids = { caption: useId(), start: useId(), startError: useId() };
    const attrs = node.attrs as EmbedAttrs;
    const stored = readEmbedAttrs(node.attrs);
    const editable = editor.isEditable;
    const [startText, setStartText] = useState<string | null>(null);
    const startInvalid = startText !== null && parseEmbedStart(startText) === undefined;

    const commitStart = () => {
        if (startText === null) return;
        const seconds = parseEmbedStart(startText);
        if (seconds === undefined) return;
        updateAttributes({ start: seconds });
        setStartText(null);
    };

    const replace = () => {
        const pos = getPos();
        if (typeof pos === "number") ui?.replaceEmbed(pos);
    };

    const thumb = stored === null ? null : embedThumb(stored.provider, stored.id);
    const providerName = stored === null ? "" : t(`providers.${stored.provider}`);

    return (
        <NodeViewWrapper
            className={cn(
                "my-3 flex flex-col gap-2 rounded-md border border-border bg-inset p-3",
                selected && "outline-2 outline-selected-edge outline-offset-2",
            )}
        >
            <div
                contentEditable={false}
                data-drag-handle=""
                className="relative aspect-video w-full overflow-hidden rounded-md bg-muted"
            >
                {thumb !== null && (
                    // oxlint-disable-next-line nextjs/no-img-element -- YouTube's fixed thumbnail inside a ProseMirror node view; next/image cannot render here
                    <img
                        src={thumb}
                        alt=""
                        draggable={false}
                        loading="lazy"
                        className="absolute inset-0 size-full object-cover"
                    />
                )}
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                    <span className="grid size-12 place-items-center rounded-full bg-card/90 text-foreground shadow-popover">
                        <Play aria-hidden="true" className="size-5" />
                    </span>
                    {stored === null && <span className="rounded-md bg-card px-2 py-1 text-meta">{t("broken")}</span>}
                </div>
                {stored !== null && (
                    <span className="absolute start-2 top-2 inline-flex items-center gap-1.5 rounded-md bg-card px-2 py-1 font-medium text-foreground text-meta shadow-popover">
                        <ProviderLogo code={stored.provider} size="xs" />
                        {providerName}
                    </span>
                )}
            </div>
            <div contentEditable={false} className="flex flex-wrap items-end gap-2">
                <div className="flex min-w-48 flex-1 flex-col gap-1">
                    <label htmlFor={ids.caption} className="font-medium text-meta">
                        {t("caption")}
                    </label>
                    <input
                        id={ids.caption}
                        type="text"
                        dir="auto"
                        value={attrs.caption}
                        readOnly={!editable}
                        maxLength={POST_TEXT_CAPS.caption}
                        placeholder={t("captionPlaceholder")}
                        onChange={(event) => updateAttributes({ caption: event.target.value })}
                        className="h-9 rounded-md border border-input bg-field px-3 text-ui outline-none placeholder:text-faint focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-focus-halo"
                    />
                </div>
                {stored?.provider === "youtube" && (
                    <div className="flex w-28 flex-col gap-1">
                        <label htmlFor={ids.start} className="font-medium text-meta">
                            {t("start")}
                        </label>
                        <input
                            id={ids.start}
                            type="text"
                            dir="ltr"
                            inputMode="numeric"
                            value={startText ?? (attrs.start === null ? "" : formatEmbedStart(attrs.start))}
                            readOnly={!editable}
                            placeholder="0:00"
                            aria-invalid={startInvalid || undefined}
                            aria-describedby={startInvalid ? ids.startError : undefined}
                            onChange={(event) => setStartText(event.target.value)}
                            onBlur={commitStart}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                    event.preventDefault();
                                    commitStart();
                                }
                            }}
                            className="h-9 rounded-md border border-input bg-field px-3 text-ui tabular-nums outline-none placeholder:text-faint focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-focus-halo aria-invalid:border-danger"
                        />
                    </div>
                )}
                <div className="flex items-center gap-1">
                    {editable && (
                        <Button type="button" variant="ghost" size="sm" onClick={replace}>
                            <RefreshCw aria-hidden="true" />
                            {t("replace")}
                        </Button>
                    )}
                    {stored !== null && (
                        <Button
                            variant="ghost"
                            size="sm"
                            render={
                                <a
                                    href={embedPageUrl(stored.provider, stored.id)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={t("open", { provider: providerName })}
                                />
                            }
                        >
                            <ExternalLink aria-hidden="true" />
                            {t("open", { provider: providerName })}
                        </Button>
                    )}
                </div>
            </div>
            {startInvalid && (
                <p id={ids.startError} contentEditable={false} role="alert" className="text-danger text-meta">
                    {t("startInvalid")}
                </p>
            )}
        </NodeViewWrapper>
    );
}
