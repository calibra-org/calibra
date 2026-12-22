"use client";

import { Fragment, Slice } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { type Editor, EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { useTranslations } from "next-intl";
import { type ReactNode, type RefObject, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuGroupLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { Bold, Code, CodeXml, List, ListOrdered, Pilcrow, PilcrowLeft, PilcrowRight, Quote, Redo2, Undo2 } from "#/icons";
import { type LightDocBlock, lightDocToJson } from "#/lib/support/light-doc";
import { classifyPlainText, codeToLightDoc, markdownToLightDoc, plainTextToLightDoc } from "#/lib/support/paste-markdown";
import { cn } from "#/lib/utils";

import { clipboardHtmlHasText, isEditorCopy } from "../core/paste";
import { NO_SLASH_VIEW, type SlashHandlers } from "../core/slash";
import { ToolButton } from "../core/tool-button";
import { blockDirectionAt, buildSupportExtensions, setBlockDirection, supportBody, supportContent } from "../presets/support";

import { htmlHasStructure, htmlToLightDoc, isCodeEditorClipboard } from "./paste-html";
import { SupportLinkPopover } from "./support-link-popover";
import { SupportSlashMenu } from "./support-slash-menu";

/** What a host can do with the editor (focus it from «پاسخ» elsewhere on the page). */
export interface SupportEditorHandle {
    focus: () => void;
}

export interface SupportEditorProps {
    /** The body as light markdown (`@raayti/shared/light-markdown`). */
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    /** Accessible name of the text area. */
    label: string;
    /** `id` of the text area, for a `<label htmlFor>`. */
    id?: string;
    /** `id`s of the hint / error under the box. */
    describedBy?: string;
    invalid?: boolean;
    autoFocus?: boolean;
    /** `large`: the new-ticket description; `compact`: the thread's reply box. */
    size?: "large" | "compact";
    /** ⌘/Ctrl+Enter. */
    onSubmit?: () => void;
    /** Image (or any) files pasted into the text: they go to the attachments, never inline. */
    onFiles?: (files: File[]) => void;
    /** Called on each keystroke that changes the text (the reply's typing heartbeat). */
    onTyping?: () => void;
    handleRef?: RefObject<SupportEditorHandle | null>;
    /** Shown at the inline end of the toolbar row (the attach buttons). */
    toolbarEnd?: ReactNode;
    /** Shown inside the box under the text (the attachment thumbnails). */
    footer?: ReactNode;
    /** The longest body the API takes; a counter shows from 80% of it, red past it. */
    maxLength?: number;
    /** The `/` menu's bug report labels, one per line. */
    bugTemplate?: string;
}

/** Heights of the empty text area per size; the lazy placeholder reserves the same box. */
export const SUPPORT_EDITOR_MIN_HEIGHT = { large: "min-h-48", compact: "min-h-24" } as const;
/** The tallest the text area grows before it scrolls inside the box. */
const MAX_HEIGHT = { large: "max-h-[min(36rem,65vh)]", compact: "max-h-[min(20rem,45vh)]" } as const;
/** The editable surface's element styles (`globals.css`: `.rich-text-content`, then the shared `.light-body`). */
const CONTENT_CLASS = "rich-text-content light-body";
/** The counter appears once the body is this share of the limit. */
const COUNTER_FROM = 0.8;

/**
 * Replaces the selection with a pasted document, opened at both ends so a one-line paste joins
 * the paragraph it lands in (the browser's own paste behaves the same way).
 */
function insertBlocks(view: EditorView, blocks: LightDocBlock[]): void {
    const nodes = lightDocToJson(blocks).map((json) => view.state.schema.nodeFromJSON(json));
    const slice = Slice.maxOpen(Fragment.fromArray(nodes));
    view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste"));
}

/**
 * The document a clipboard holds, or `null` to let the editor paste it itself (its own copy, an
 * empty clipboard).
 *
 * - Files with no text beside them (a screenshot): the attachments take them.
 * - A code editor's copy: one code block (a single line stays plain text).
 * - HTML with structure (a rendered chat answer, a web page, Google Docs, Word): cleaned and walked
 *   by `htmlToLightDoc`.
 * - Plain text: Markdown, code or prose by `classifyPlainText`.
 */
function pasteBlocks(data: DataTransfer): LightDocBlock[] | null {
    const html = data.getData("text/html");
    const text = data.getData("text/plain");
    if (html !== "" && isEditorCopy(html)) return null;
    if (isCodeEditorClipboard(Array.from(data.types), html) && text !== "") {
        return text.includes("\n") ? codeToLightDoc(text) : plainTextToLightDoc(text);
    }
    if (html !== "" && htmlHasStructure(html) && clipboardHtmlHasText(html)) return htmlToLightDoc(html);
    if (text.trim() === "") return null;
    switch (classifyPlainText(text)) {
        case "markdown":
            return markdownToLightDoc(text);
        case "code":
            return codeToLightDoc(text);
        case "plain":
            return plainTextToLightDoc(text);
    }
}

/**
 * The support ticket's editor (`presets/support.ts` on the shared rich-text core), loaded lazily
 * through `LazySupportEditor`. One box: a grouped toolbar (undo / redo · bold, inline code, link ·
 * lists, quote, code block · direction) that scrolls sideways on a phone, the text with the same
 * `light-body` look as the sent message, Markdown shortcuts as you type (Persian keyboard ones too),
 * a `/` menu, ⌘/Ctrl+K for a link, Tab / Shift+Tab in lists and code, and a paste that formats
 * Markdown and rendered chat answers (`#/lib/support/paste-markdown`, `./paste-html`). Its value is
 * light-markdown text, so drafts, length checks and the API stay plain strings. The text grows to a
 * cap and then scrolls inside the box; the host's attachment thumbnails sit in its footer with the
 * length counter. Pasted and dropped files are handed to the host's attachments (the box sits in an
 * `AttachmentDropArea`, which takes the drop).
 */
export function SupportEditor({
    value,
    onChange,
    placeholder,
    label,
    id,
    describedBy,
    invalid,
    autoFocus,
    size = "large",
    onSubmit,
    onFiles,
    onTyping,
    handleRef,
    toolbarEnd,
    footer,
    maxLength,
    bugTemplate,
}: SupportEditorProps) {
    const t = useTranslations("Support.editor");
    const lastEmittedRef = useRef<string | null>(null);
    const callbacks = useRef({ onChange, onSubmit, onFiles, onTyping });
    useLayoutEffect(() => {
        callbacks.current = { onChange, onSubmit, onFiles, onTyping };
    });
    const [linkOpen, setLinkOpen] = useState(false);
    const [refs] = useState(() => ({
        submit: { current: () => callbacks.current.onSubmit?.() },
        link: { current: () => setLinkOpen(true) },
        slash: { current: NO_SLASH_VIEW.current } as { current: SlashHandlers },
    }));
    const [frame, setFrame] = useState<HTMLDivElement | null>(null);

    const editor = useEditor({
        extensions: buildSupportExtensions({ placeholder, submit: refs.submit, link: refs.link, slash: refs.slash }),
        content: supportContent(value),
        autofocus: autoFocus ? "end" : false,
        editorProps: {
            attributes: {
                class: cn(CONTENT_CLASS, SUPPORT_EDITOR_MIN_HEIGHT[size], "outline-none"),
                dir: "rtl",
                role: "textbox",
                "aria-multiline": "true",
                "aria-label": label,
                ...(id === undefined ? {} : { id }),
                ...(describedBy === undefined ? {} : { "aria-describedby": describedBy }),
                ...(invalid ? { "aria-invalid": "true" } : {}),
            },
            handlePaste: (view, event) => {
                const data = event.clipboardData;
                if (!data) return false;
                const files = Array.from(data.files);
                if (
                    files.length > 0 &&
                    !clipboardHtmlHasText(data.getData("text/html")) &&
                    data.getData("text/plain").trim() === ""
                ) {
                    event.preventDefault();
                    callbacks.current.onFiles?.(files);
                    return true;
                }
                if (view.state.selection.$from.parent.type.spec.code) {
                    const text = data.getData("text/plain");
                    if (text === "") return false;
                    view.dispatch(view.state.tr.insertText(text.replace(/\r\n?/g, "\n")).scrollIntoView());
                    return true;
                }
                const blocks = pasteBlocks(data);
                if (blocks === null) return false;
                event.preventDefault();
                if (blocks.length > 0) insertBlocks(view, blocks);
                return true;
            },
            /** Dropped files belong to the attachments (the surrounding drop area adds them). */
            handleDrop: (_view, event) => (event.dataTransfer?.files.length ?? 0) > 0,
        },
        onUpdate: ({ editor: instance, transaction }) => {
            const body = supportBody(instance.getJSON());
            if (body === lastEmittedRef.current) return;
            lastEmittedRef.current = body;
            callbacks.current.onChange(body);
            if (transaction.docChanged) callbacks.current.onTyping?.();
        },
        immediatelyRender: false,
    });

    useImperativeHandle(handleRef, () => ({ focus: () => editor?.commands.focus("end") }), [editor]);

    useEffect(() => {
        if (!editor) return;
        if (value === lastEmittedRef.current) return;
        if (supportBody(editor.getJSON()) === value) {
            lastEmittedRef.current = value;
            return;
        }
        lastEmittedRef.current = value;
        editor.commands.setContent(supportContent(value), { emitUpdate: false });
    }, [value, editor]);

    const length = maxLength === undefined ? 0 : [...value.trim()].length;
    const counter =
        maxLength !== undefined && length >= maxLength * COUNTER_FROM ? (
            <span
                className={cn(
                    "ms-auto shrink-0 text-micro tabular-nums",
                    length > maxLength ? "text-danger" : "text-muted-foreground",
                )}
                aria-live="polite"
            >
                {t("counter", { count: length, max: maxLength })}
            </span>
        ) : null;

    return (
        <div
            ref={setFrame}
            className={cn(
                "relative flex flex-col rounded-md border border-input bg-field transition-[box-shadow,border-color] hover:border-input-hover focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20",
                invalid && "border-danger ring-danger/20 hover:border-danger focus-within:border-danger",
            )}
        >
            <SupportToolbar editor={editor} label={t("toolbar")} end={toolbarEnd} linkOpen={linkOpen} onLinkOpen={setLinkOpen} />
            <div className={cn("min-w-0 overflow-y-auto overscroll-contain", MAX_HEIGHT[size])}>
                <EditorContent editor={editor} className={cn("min-w-0 cursor-text", SUPPORT_EDITOR_MIN_HEIGHT[size])} />
            </div>
            {footer || counter ? (
                <div className="flex flex-wrap items-end gap-2 border-border-subtle border-t px-3 py-2">
                    {footer ? <div className="min-w-0 flex-1">{footer}</div> : null}
                    {counter}
                </div>
            ) : null}
            {editor && frame ? (
                <SupportSlashMenu
                    editor={editor}
                    container={frame}
                    handlersRef={refs.slash}
                    bugTemplate={bugTemplate ?? t("slash.bugTemplate")}
                />
            ) : null}
        </div>
    );
}

/** A thin rule between toolbar groups. */
function Divider() {
    return <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border" />;
}

const DIRECTION_ICON = { auto: Pilcrow, rtl: PilcrowLeft, ltr: PilcrowRight } as const;

interface SupportToolbarProps {
    editor: Editor | null;
    label: string;
    end?: ReactNode;
    linkOpen: boolean;
    onLinkOpen: (open: boolean) => void;
}

/**
 * The toolbar row; it renders (disabled) before the editor mounts so nothing moves. Its groups
 * scroll sideways when the row is narrower than they are (a phone), while the host's end slot stays.
 */
function SupportToolbar({ editor, label, end, linkOpen, onLinkOpen }: SupportToolbarProps) {
    const t = useTranslations("Support.editor");
    const state = useEditorState({
        editor,
        selector: ({ editor: instance }) =>
            instance
                ? {
                      bold: instance.isActive("bold"),
                      code: instance.isActive("code"),
                      link: instance.isActive("link"),
                      bulletList: instance.isActive("bulletList"),
                      orderedList: instance.isActive("orderedList"),
                      blockquote: instance.isActive("blockquote"),
                      codeBlock: instance.isActive("codeBlock"),
                      canUndo: instance.can().undo(),
                      canRedo: instance.can().redo(),
                      direction: blockDirectionAt(instance) ?? "auto",
                  }
                : null,
    });
    const run = (command: (instance: Editor) => void) => () => {
        if (editor) command(editor);
    };
    const disabled = editor === null;
    const inCode = state?.codeBlock === true;
    const codeReason = inCode ? t("codeBlockOnly") : undefined;
    const direction = (state?.direction ?? "auto") as keyof typeof DIRECTION_ICON;
    const DirectionIcon = DIRECTION_ICON[direction];
    return (
        <div className="flex h-10 min-w-0 items-center gap-1 border-border-subtle border-b ps-1.5 pe-1.5">
            <div
                role="toolbar"
                aria-label={label}
                className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
                <ToolButton
                    label={t("undo")}
                    keys="Mod+Z"
                    disabled={disabled || !state?.canUndo}
                    onClick={run((e) => e.chain().focus().undo().run())}
                >
                    <Undo2 aria-hidden="true" />
                </ToolButton>
                <ToolButton
                    label={t("redo")}
                    keys="Mod+Shift+Z"
                    disabled={disabled || !state?.canRedo}
                    onClick={run((e) => e.chain().focus().redo().run())}
                >
                    <Redo2 aria-hidden="true" />
                </ToolButton>
                <Divider />
                <ToolButton
                    label={t("bold")}
                    keys="Mod+B"
                    active={state?.bold}
                    disabled={disabled}
                    disabledReason={codeReason}
                    onClick={run((e) => e.chain().focus().toggleBold().run())}
                >
                    <Bold aria-hidden="true" />
                </ToolButton>
                <ToolButton
                    label={t("code")}
                    keys="Mod+E"
                    active={state?.code}
                    disabled={disabled}
                    disabledReason={codeReason}
                    onClick={run((e) => e.chain().focus().toggleCode().run())}
                >
                    <Code aria-hidden="true" />
                </ToolButton>
                <SupportLinkPopover
                    editor={editor}
                    active={state?.link === true}
                    open={linkOpen}
                    onOpenChange={onLinkOpen}
                    disabled={disabled}
                    disabledReason={codeReason}
                />
                <Divider />
                <ToolButton
                    label={t("bulletList")}
                    keys="Mod+Shift+8"
                    active={state?.bulletList}
                    disabled={disabled}
                    onClick={run((e) => e.chain().focus().toggleBulletList().run())}
                >
                    <List aria-hidden="true" />
                </ToolButton>
                <ToolButton
                    label={t("orderedList")}
                    keys="Mod+Shift+7"
                    active={state?.orderedList}
                    disabled={disabled}
                    onClick={run((e) => e.chain().focus().toggleOrderedList().run())}
                >
                    <ListOrdered aria-hidden="true" />
                </ToolButton>
                <ToolButton
                    label={t("quote")}
                    keys="Mod+Shift+B"
                    active={state?.blockquote}
                    disabled={disabled}
                    onClick={run((e) => e.chain().focus().toggleBlockquote().run())}
                >
                    <Quote aria-hidden="true" />
                </ToolButton>
                <ToolButton
                    label={t("codeBlock")}
                    keys="Mod+Alt+C"
                    active={state?.codeBlock}
                    disabled={disabled}
                    onClick={run((e) => e.chain().focus().toggleCodeBlock().run())}
                >
                    <CodeXml aria-hidden="true" />
                </ToolButton>
                <Divider />
                <DropdownMenu>
                    <DropdownMenuTrigger
                        disabled={disabled}
                        render={(props) => (
                            <ToolButton
                                {...props}
                                disabledReason={codeReason}
                                label={t("direction.button")}
                                data-support-direction=""
                                active={direction !== "auto"}
                            >
                                <DirectionIcon aria-hidden="true" />
                            </ToolButton>
                        )}
                    />
                    <DropdownMenuContent align="start" className="w-48">
                        <DropdownMenuGroup>
                            <DropdownMenuGroupLabel>{t("direction.title")}</DropdownMenuGroupLabel>
                            <DropdownMenuRadioGroup
                                value={direction}
                                onValueChange={(next) => {
                                    if (editor) setBlockDirection(editor, next === "auto" ? null : (next as "rtl" | "ltr"));
                                }}
                            >
                                {(["auto", "rtl", "ltr"] as const).map((value) => {
                                    const Icon = DIRECTION_ICON[value];
                                    return (
                                        <DropdownMenuRadioItem key={value} value={value} title={t(`direction.${value}Hint`)}>
                                            <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                                            {t(`direction.${value}`)}
                                        </DropdownMenuRadioItem>
                                    );
                                })}
                            </DropdownMenuRadioGroup>
                        </DropdownMenuGroup>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
            {end ? <div className="flex shrink-0 items-center gap-1 border-border-subtle border-s ps-1">{end}</div> : null}
        </div>
    );
}
