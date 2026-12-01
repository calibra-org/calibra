"use client";

import type { LinkTarget, LinkValue } from "@raayti/links";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { type Editor, EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import DOMPurify from "isomorphic-dompurify";
import { useTranslations } from "next-intl";
import { type KeyboardEvent, memo, type ReactNode, useEffect, useId, useRef, useState } from "react";

import { richTextHref } from "#/components/link-picker/href";
import { LazyLinkPickerPanel } from "#/components/link-picker/lazy-panel";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { ALLOWED_LINK_HREF, linkDisplayText, normalizeLinkHref } from "#/components/ui/rich-text-link";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Bold, Heading2, Heading3, Italic, Link2, List, ListOrdered, Quote } from "#/icons";
import { cn } from "#/lib/utils";

const SANITIZER_OPTIONS = {
    ALLOWED_TAGS: ["p", "br", "strong", "em", "ul", "ol", "li", "h2", "h3", "blockquote", "a", "code", "pre"],
    ALLOWED_ATTR: ["href", "target", "rel"],
    ALLOWED_URI_REGEXP: ALLOWED_LINK_HREF,
};

/**
 * Sanitizes editor-produced HTML before it leaves the form. The same allowlist is applied on the
 * API side via `sanitize-html` — both layers exist because admin operators are trusted but not
 * infallible, and a compromised admin session shouldn't be able to plant `<script>` on the
 * storefront.
 */
export function sanitizeProductHtml(html: string): string {
    return DOMPurify.sanitize(html, SANITIZER_OPTIONS);
}

export interface RichTextEditorProps {
    value: string;
    onChange: (html: string) => void;
    placeholder?: string;
    /** `auto` lets the content pick its direction (an empty editor follows the page). */
    dir?: "ltr" | "rtl" | "auto";
    minHeightClass?: string;
}

/**
 * Element styles for the editable surface. The admin doesn't ship `@tailwindcss/typography`, and
 * Tailwind's preflight resets headings, list markers and blockquotes to plain text — without these
 * the H2 / list / quote buttons apply the node but look like they did nothing.
 */
const CONTENT_CLASS = cn(
    "max-w-none px-3 py-2 text-foreground text-sm leading-relaxed focus:outline-none",
    "[&_p]:my-2 [&_strong]:font-semibold",
    "[&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:font-semibold [&_h2]:text-lg [&_h2]:leading-snug",
    "[&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:font-semibold [&_h3]:text-base [&_h3]:leading-snug",
    "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:ps-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:ps-5",
    "[&_li]:my-0.5 [&_li_p]:my-0 [&_li]:marker:text-muted-foreground",
    "[&_blockquote]:my-2 [&_blockquote]:border-border [&_blockquote]:border-s-2 [&_blockquote]:ps-3 [&_blockquote]:text-muted-foreground",
    "[&_a]:text-link [&_a]:underline [&_a]:underline-offset-2",
    "[&>*:first-child]:mt-0",
);

/** Toolbar pressed flags, re-derived on every editor transaction (typing, clicks, selection moves). */
interface ActiveMarks {
    bold: boolean;
    italic: boolean;
    heading2: boolean;
    heading3: boolean;
    bulletList: boolean;
    orderedList: boolean;
    blockquote: boolean;
    link: boolean;
}

const NO_ACTIVE_MARKS: ActiveMarks = {
    bold: false,
    italic: false,
    heading2: false,
    heading3: false,
    bulletList: false,
    orderedList: false,
    blockquote: false,
    link: false,
};

function readActiveMarks(editor: Editor | null): ActiveMarks {
    if (!editor) return NO_ACTIVE_MARKS;
    return {
        bold: editor.isActive("bold"),
        italic: editor.isActive("italic"),
        heading2: editor.isActive("heading", { level: 2 }),
        heading3: editor.isActive("heading", { level: 3 }),
        bulletList: editor.isActive("bulletList"),
        orderedList: editor.isActive("orderedList"),
        blockquote: editor.isActive("blockquote"),
        link: editor.isActive("link"),
    };
}

/**
 * Tiptap-based rich-text editor for the product description. Stores sanitized HTML. The toolbar
 * covers the parity surface (bold, italic, link, headings, lists, quote); the storefront renders
 * the stored HTML verbatim through its existing renderer.
 *
 * The Persian default direction means the editor mounts with `dir="rtl"`; pass `dir="ltr"` from
 * the English tab.
 *
 * Tiptap v3 no longer re-renders the host on every transaction, so the toolbar's pressed state
 * subscribes through `useEditorState` — otherwise the highlight would lag the cursor. The toolbar
 * also renders (disabled) before the editor mounts so the box doesn't grow when it does.
 */
export function RichTextEditor({ value, onChange, placeholder, dir = "rtl", minHeightClass = "min-h-44" }: RichTextEditorProps) {
    const t = useTranslations("RichTextEditor");
    /**
     * The last value this editor emitted. When it comes straight back through `value` it is our
     * own echo, so the sync effect skips it instead of serializing the whole document a second
     * time per keystroke; only a genuinely external value (form reset, server reload) reaches
     * `setContent`.
     */
    const lastEmittedRef = useRef<string | null>(null);

    const editor = useEditor({
        extensions: [
            StarterKit.configure({
                heading: { levels: [2, 3] },
                codeBlock: false,
                /** Registered separately below with our rel/target; StarterKit v3 would add a second copy. */
                link: false,
                /** The sanitizer drops `<u>`, so Ctrl+U would underline text that vanishes on save. */
                underline: false,
                /** Same for `<s>` (Ctrl+Shift+S) and `<hr>` (the `---` input rule): neither survives sanitizing. */
                strike: false,
                horizontalRule: false,
            }),
            Link.configure({ openOnClick: false, HTMLAttributes: { rel: "noopener nofollow", target: "_blank" } }),
            Placeholder.configure({ placeholder: placeholder ?? t("placeholder") }),
        ],
        content: value,
        editorProps: {
            attributes: {
                class: cn(CONTENT_CLASS, minHeightClass),
                dir,
            },
        },
        onUpdate: ({ editor: instance }) => {
            const sanitized = sanitizeProductHtml(instance.getHTML());
            lastEmittedRef.current = sanitized;
            onChange(sanitized);
        },
        immediatelyRender: false,
    });

    const active = useEditorState({ editor, selector: ({ editor: instance }) => readActiveMarks(instance) }) ?? NO_ACTIVE_MARKS;

    useEffect(() => {
        if (!editor) return;
        if (value === lastEmittedRef.current) return;
        lastEmittedRef.current = null;
        if (editor.getHTML() !== value) {
            editor.commands.setContent(value, { emitUpdate: false });
        }
    }, [value, editor]);

    return (
        <div className="rounded-md border border-border bg-card focus-within:border-ring dark:border-input dark:bg-field focus-within:ring-2 focus-within:ring-ring/40">
            <EditorToolbar editor={editor} active={active} />
            {editor ? <EditorContent editor={editor} /> : <div className={cn("px-3 py-2", minHeightClass)} aria-hidden="true" />}
        </div>
    );
}

/**
 * Formatting toolbar. Memoized on the editor instance and the pressed-state object (which
 * `useEditorState` keeps referentially stable until a flag flips), so typing — which re-renders
 * the editor host through the form field on every keystroke — leaves the buttons alone.
 */
const EditorToolbar = memo(function EditorToolbar({ editor, active }: { editor: Editor | null; active: ActiveMarks }) {
    const t = useTranslations("RichTextEditor");
    const disabled = editor === null;
    const run = (command: (instance: Editor) => void) => () => {
        if (editor) command(editor);
    };

    return (
        <div
            role="toolbar"
            aria-label={t("toolbarLabel")}
            className="flex flex-wrap items-center gap-0.5 border-border border-b px-1 py-1"
        >
            <ToolbarButton
                label={t("bold")}
                disabled={disabled}
                onClick={run((e) => e.chain().focus().toggleBold().run())}
                active={active.bold}
            >
                <Bold className="size-3.5" aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton
                label={t("italic")}
                disabled={disabled}
                onClick={run((e) => e.chain().focus().toggleItalic().run())}
                active={active.italic}
            >
                <Italic className="size-3.5" aria-hidden="true" />
            </ToolbarButton>
            <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
            <ToolbarButton
                label={t("heading2")}
                disabled={disabled}
                onClick={run((e) => e.chain().focus().toggleHeading({ level: 2 }).run())}
                active={active.heading2}
            >
                <Heading2 className="size-3.5" aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton
                label={t("heading3")}
                disabled={disabled}
                onClick={run((e) => e.chain().focus().toggleHeading({ level: 3 }).run())}
                active={active.heading3}
            >
                <Heading3 className="size-3.5" aria-hidden="true" />
            </ToolbarButton>
            <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
            <ToolbarButton
                label={t("bulletList")}
                disabled={disabled}
                onClick={run((e) => e.chain().focus().toggleBulletList().run())}
                active={active.bulletList}
            >
                <List className="size-3.5" aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton
                label={t("orderedList")}
                disabled={disabled}
                onClick={run((e) => e.chain().focus().toggleOrderedList().run())}
                active={active.orderedList}
            >
                <ListOrdered className="size-3.5" aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton
                label={t("blockquote")}
                disabled={disabled}
                onClick={run((e) => e.chain().focus().toggleBlockquote().run())}
                active={active.blockquote}
            >
                <Quote className="size-3.5" aria-hidden="true" />
            </ToolbarButton>
            <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
            <LinkControl editor={editor} active={active.link} />
        </div>
    );
});

interface LinkControlProps {
    editor: Editor | null;
    active: boolean;
}

/** How the link popover sets a link: pick a page of the shop, or type an address. */
type LinkMode = "shop" | "address";

/**
 * Toolbar link button + popover. Its primary way is the shop link picker ("A page of your shop"):
 * the picked target becomes an id-based href (`/category/12`, which the storefront redirects to the
 * localized slug) because rich text stores a plain href that nothing resolves later. The "Address"
 * mode is the raw field, prefilled with the link under the cursor and validated against the same
 * scheme allowlist the sanitizer enforces (a bare `example.com` gets `https://`, `mailto:` / `tel:`
 * work); an empty value removes the link. The picker's "another website" option hands off to it.
 * With nothing selected and the cursor outside a link, the target's name (or the address) is
 * inserted as the link text.
 *
 * Deliberately not a `<form>`: the popover portals out of the DOM, but React still bubbles its
 * `submit` into the surrounding product form, which would save the whole product on Enter.
 */
function LinkControl({ editor, active }: LinkControlProps) {
    const t = useTranslations("RichTextEditor");
    const inputId = useId();
    const errorId = useId();
    const [open, setOpen] = useState(false);
    const [mode, setMode] = useState<LinkMode>("shop");
    const [draft, setDraft] = useState("");
    const [invalid, setInvalid] = useState(false);
    const addressRef = useRef<HTMLInputElement>(null);

    /** The address field takes focus when it shows (opening on an existing link, or the picker's hand-off). */
    useEffect(() => {
        if (!open || mode !== "address") return;
        const frame = requestAnimationFrame(() => addressRef.current?.focus());
        return () => cancelAnimationFrame(frame);
    }, [open, mode]);

    const onOpenChange = (next: boolean) => {
        if (next && editor) {
            const current = (editor.getAttributes("link").href as string | undefined) ?? "";
            setDraft(current);
            setMode(current ? "address" : "shop");
            setInvalid(false);
        }
        setOpen(next);
    };

    const removeLink = () => {
        editor?.chain().focus().extendMarkRange("link").unsetLink().run();
        setOpen(false);
    };

    /** Writes `href` on the selection, or inserts `text` carrying it at a bare cursor. */
    const setHref = (href: string, text: string) => {
        if (!editor) return;
        if (editor.state.selection.empty && !editor.isActive("link")) {
            /** A bare cursor has no text to wrap — `setLink` would only arm a stored mark and nothing visible happens. */
            editor
                .chain()
                .focus()
                .insertContent({ type: "text", text, marks: [{ type: "link", attrs: { href } }] })
                .run();
        } else {
            editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
        }
        setOpen(false);
    };

    const apply = () => {
        if (!editor) return;
        const result = normalizeLinkHref(draft);
        if (result.kind === "invalid") {
            setInvalid(true);
            return;
        }
        if (result.kind === "remove") {
            removeLink();
            return;
        }
        setHref(result.href, linkDisplayText(result.href));
    };

    const pick = (link: LinkValue, target: LinkTarget | null) => {
        const href = richTextHref(link, target);
        const result = href === null ? null : normalizeLinkHref(href);
        if (result?.kind !== "set") {
            /** Nothing storable (should not happen for a picked target): let the merchant type it instead. */
            setDraft(href ?? "");
            setMode("address");
            return;
        }
        setHref(result.href, target?.label || linkDisplayText(result.href));
    };

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        apply();
    };

    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger
                disabled={editor === null}
                render={(props) => (
                    <IconButton
                        {...props}
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={t("link")}
                        aria-pressed={active}
                        className={cn(active && "bg-accent text-accent-foreground")}
                    >
                        <Link2 className="size-3.5" aria-hidden="true" />
                    </IconButton>
                )}
            />
            <PopoverContent className="flex w-[26rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden p-0">
                <div className="border-border border-b p-2">
                    <SegmentedControl aria-label={t("linkModeLabel")} value={mode} onValueChange={setMode} className="w-full">
                        <SegmentedControlItem value="shop" className="flex-1">
                            {t("linkModeShop")}
                        </SegmentedControlItem>
                        <SegmentedControlItem value="address" className="flex-1">
                            {t("linkModeAddress")}
                        </SegmentedControlItem>
                    </SegmentedControl>
                </div>
                {mode === "shop" ? (
                    <LazyLinkPickerPanel
                        value={null}
                        onPick={pick}
                        onClose={() => setOpen(false)}
                        onExternal={(initial) => {
                            setDraft(initial);
                            setInvalid(false);
                            setMode("address");
                        }}
                    />
                ) : (
                    <div className="flex flex-col gap-2 p-3">
                        <label htmlFor={inputId} className="font-medium text-xs">
                            {t("linkUrl")}
                        </label>
                        <Input
                            id={inputId}
                            dir="ltr"
                            inputMode="url"
                            autoComplete="off"
                            ref={addressRef}
                            placeholder="https://"
                            value={draft}
                            aria-invalid={invalid || undefined}
                            aria-describedby={invalid ? errorId : undefined}
                            onChange={(event) => {
                                setDraft(event.target.value);
                                setInvalid(false);
                            }}
                            onKeyDown={onKeyDown}
                        />
                        {invalid ? (
                            <p id={errorId} role="alert" className="text-destructive text-xs">
                                {t("linkInvalid")}
                            </p>
                        ) : null}
                        <div className="flex items-center justify-end gap-2 pt-1">
                            {active ? (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    tone="danger"
                                    className="me-auto"
                                    onClick={removeLink}
                                >
                                    {t("linkRemove")}
                                </Button>
                            ) : null}
                            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
                                {t("linkCancel")}
                            </Button>
                            <Button variant="primary" type="button" size="sm" onClick={apply}>
                                {t("linkApply")}
                            </Button>
                        </div>
                    </div>
                )}
            </PopoverContent>
        </Popover>
    );
}

interface ToolbarButtonProps {
    children: ReactNode;
    /** Accessible name; also the hover/focus tooltip. */
    label: string;
    onClick: () => void;
    /** Whether the mark/node is active at the cursor, exposed as `aria-pressed`. */
    active?: boolean;
    disabled?: boolean;
}

function ToolbarButton({ children, label, onClick, active = false, disabled = false }: ToolbarButtonProps) {
    return (
        <IconButton
            type="button"
            variant="ghost"
            size="xs"
            aria-label={label}
            aria-pressed={active}
            disabled={disabled}
            className={cn(active && "bg-accent text-accent-foreground")}
            onClick={onClick}
        >
            {children}
        </IconButton>
    );
}
