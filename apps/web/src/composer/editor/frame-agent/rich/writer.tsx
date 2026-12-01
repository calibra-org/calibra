"use client";

import { Toolbar } from "@base-ui/react/toolbar";
import { type RichDoc, richToProseMirror } from "@calibra/composer";
import { coerceLink, type LinkValue, stableHref } from "@calibra/links";
import { type Editor, EditorContent, useEditor, useEditorState } from "@tiptap/react";
import {
    Bold,
    Check,
    Heading2,
    Heading3,
    Italic,
    Link2,
    List,
    ListOrdered,
    type LucideIcon,
    Minus,
    Pilcrow,
    Plus,
    Quote,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { RichTextClasses } from "#/lib/content/rich-text";
import { cn } from "#/templates/bazaar/lib/cn";

import type { FrameMessage, RichRule } from "../../protocol";

import { type LinkAnswer, richBus } from "./bus";
import { type WriterHandlers, writerExtensions } from "./extensions";
import { type BlockChoice, filterChoices, ownDoc, sameJson, type WriterOutput, writerOutput } from "./model";
import { cleanPastedHtml, cleanPastedText } from "./paste";

/**
 * One formatted text written in place on the canvas (tiptap, mounted in the page's own slot next to
 * the text it replaces, with the template's classes, so it looks exactly like the shop page).
 * While the merchant writes, the document goes to the shell as structured JSON (debounced, flushed
 * on blur and before undo), never as markup; the shell owns history, so Ctrl/⌘+Z asks it. A value
 * the shell sends back is either the echo of what was written (ignored) or a real change (an undo,
 * a restore: the writer adopts it and keeps the caret). Outside writing it stays mounted read-only
 * while the page's own rendering is behind the draft.
 *
 * Chrome (rendered in the frame's body, `data-cmp-rich-chrome`): a selection toolbar (Base UI
 * Toolbar: bold, italic, link, block types), the "/" block menu, a "+" on an empty line, and a
 * status pill (words, characters against the cap, the first problem, Done).
 */

const COMMIT_MS = 220;

export interface WriterMount {
    key: string;
    slot: HTMLElement;
    classes: RichTextClasses;
    /** What to show: the language's document (`null`: nothing written). */
    doc: RichDoc | null;
    /** The language the shown document is in (an English page may show the Persian fallback). */
    docLocale: "fa" | "en";
    rule: RichRule | null;
    editing: { point: { x: number; y: number } | null; seq: number } | null;
    /** The stored value, for the fallback note. */
    value: unknown;
}

interface Props {
    mount: WriterMount;
    /** The canvas language (what is being written). */
    locale: "fa" | "en";
    linkAnswer: LinkAnswer | null;
    post: (message: FrameMessage) => void;
}

/** The slash query at the caret: an empty-ish paragraph that starts with "/" and the caret at its end. */
interface Slash {
    start: number;
    query: string;
}

interface WriterView {
    editable: boolean;
    focused: boolean;
    empty: boolean;
    from: number;
    to: number;
    bold: boolean;
    italic: boolean;
    link: boolean;
    block: BlockChoice | null;
    slash: Slash | null;
    /** The caret sits in an empty paragraph (the "+" shows). */
    blankLine: boolean;
}

function readView(editor: Editor): WriterView {
    const { selection } = editor.state;
    const { $from, empty } = selection;
    const parent = $from.parent;
    const text = parent.textContent;
    const paragraph = parent.type.name === "paragraph";
    const slash =
        empty && paragraph && text.startsWith("/") && $from.parentOffset === text.length && text.length <= 24 && !/\s/.test(text)
            ? { start: $from.start(), query: text.slice(1) }
            : null;
    return {
        editable: editor.isEditable,
        focused: editor.isFocused,
        empty,
        from: selection.from,
        to: selection.to,
        bold: editor.isActive("bold"),
        italic: editor.isActive("italic"),
        link: editor.isActive("link"),
        block: blockAt(editor),
        slash,
        blankLine: empty && paragraph && text === "" && !editor.isActive("listItem") && !editor.isActive("blockquote"),
    };
}

function blockAt(editor: Editor): BlockChoice | null {
    if (editor.isActive("heading", { level: 2 })) return "h2";
    if (editor.isActive("heading", { level: 3 })) return "h3";
    if (editor.isActive("bulletList")) return "ul";
    if (editor.isActive("orderedList")) return "ol";
    if (editor.isActive("blockquote")) return "quote";
    if (editor.isActive("paragraph")) return "p";
    return null;
}

const CHOICE_ICON: Record<BlockChoice, LucideIcon> = {
    p: Pilcrow,
    h2: Heading2,
    h3: Heading3,
    ul: List,
    ol: ListOrdered,
    quote: Quote,
    hr: Minus,
};

const CHOICE_HINT: Record<BlockChoice, string> = { p: "", h2: "##", h3: "###", ul: "-", ol: "1.", quote: ">", hr: "---" };

/** Applies a block choice to the caret's block (after the slash query, if any, is removed). */
function applyChoice(editor: Editor, choice: BlockChoice, slash: Slash | null): void {
    let chain = editor.chain().focus();
    if (slash) chain = chain.deleteRange({ from: slash.start, to: slash.start + 1 + slash.query.length });
    switch (choice) {
        case "p":
            chain = chain.setParagraph();
            break;
        case "h2":
        case "h3":
            chain = chain.setNode("heading", { level: choice === "h2" ? 2 : 3 });
            break;
        case "ul":
            chain = editor.isActive("bulletList") ? chain : chain.toggleBulletList();
            break;
        case "ol":
            chain = editor.isActive("orderedList") ? chain : chain.toggleOrderedList();
            break;
        case "quote":
            chain = editor.isActive("blockquote") ? chain : chain.toggleWrap("blockquote");
            break;
        case "hr":
            chain = chain.setHorizontalRule();
            break;
    }
    chain.run();
}

/** Toggles a block type from the toolbar (pressing the active one goes back to a paragraph). */
function toggleBlock(editor: Editor, choice: BlockChoice): void {
    const chain = editor.chain().focus();
    if (choice === "h2" || choice === "h3") {
        const level = choice === "h2" ? 2 : 3;
        (editor.isActive("heading", { level }) ? chain.setParagraph() : chain.setNode("heading", { level })).run();
    } else if (choice === "ul") chain.toggleBulletList().run();
    else if (choice === "ol") chain.toggleOrderedList().run();
    else if (choice === "quote") chain.toggleWrap("blockquote").run();
}

/** The selection's box in the frame's viewport. */
function selectionBox(editor: Editor): { top: number; left: number; width: number; height: number } {
    const { from, to } = editor.state.selection;
    const start = editor.view.coordsAtPos(from);
    const end = editor.view.coordsAtPos(to, -1);
    const top = Math.min(start.top, end.top);
    const bottom = Math.max(start.bottom, end.bottom);
    const left = Math.min(start.left, end.left);
    const right = Math.max(start.right, end.right);
    return { top, left, width: Math.max(1, right - left), height: bottom - top };
}

/** Where a floating piece of chrome goes: centred over the selection, below it when there is no room above. */
function place(box: { top: number; left: number; width: number; height: number }, size: { width: number; height: number }) {
    const margin = 8;
    const above = box.top - size.height - margin;
    const top = above >= margin ? above : box.top + box.height + margin;
    const left = Math.min(Math.max(margin, box.left + box.width / 2 - size.width / 2), window.innerWidth - size.width - margin);
    return { top, left };
}

/** Re-renders on scroll / resize (fixed chrome follows the text). */
function useViewportTick(active: boolean): number {
    const [tick, setTick] = useState(0);
    useEffect(() => {
        if (!active) return;
        let frame = 0;
        const bump = () => {
            if (!frame) {
                frame = requestAnimationFrame(() => {
                    frame = 0;
                    setTick((value) => value + 1);
                });
            }
        };
        window.addEventListener("scroll", bump, { passive: true, capture: true });
        window.addEventListener("resize", bump);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener("scroll", bump, { capture: true });
            window.removeEventListener("resize", bump);
        };
    }, [active]);
    return tick;
}

const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

/** Whether `until` (a timestamp) is still ahead. */
const pending = (until: number) => Date.now() < until;

/** The writer's output per document state (a ProseMirror document is immutable: one conversion each). */
const outputs = new WeakMap<object, WriterOutput>();

function outputOf(editor: Editor, rule: RichRule): WriterOutput {
    const doc = editor.state.doc;
    const hit = outputs.get(doc);
    if (hit) return hit;
    const out = writerOutput(editor.getJSON(), rule);
    outputs.set(doc, out);
    return out;
}

/** The selection toolbar's size: 28px buttons with 2px gaps, 3px padding, 9px separators. */
function barSize(buttons: number, separators: number): { width: number; height: number } {
    return { width: buttons * 30 + separators * 9 + 6, height: 34 };
}

export function Writer({ mount, locale, linkAnswer, post }: Props) {
    const t = useTranslations("composer.editor.rich");
    const issues = useTranslations("composer.editor.issues");
    const { key, rule } = mount;
    const editing = mount.editing !== null && rule !== null;

    const handlers = useRef<WriterHandlers>({
        onHistory: () => false,
        onLink: () => false,
        onEscape: () => false,
        onMenuKey: () => false,
    });
    /** Docs sent to the shell whose echo has not come back yet (their echo is not a change). */
    const sent = useRef<(RichDoc | null)[]>([]);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const linkPending = useRef<{ from: number; to: number } | null>(null);
    /** Focus may bounce back to the shell as its link picker closes: until then a blur is not the end of writing. */
    const linkGrace = useRef(0);
    /** The next commit starts its own undo step (a paste, a block or format change, a link). */
    const boundary = useRef(false);

    const classesKey = JSON.stringify(mount.classes);
    const dir = mount.docLocale === "en" ? "ltr" : "rtl";
    const editor = useEditor(
        {
            // oxlint-disable-next-line react/refs -- the extension reads the ref only when a key is pressed, never while rendering
            extensions: writerExtensions({
                classes: mount.classes,
                placeholder: { empty: t("placeholderEmpty"), line: t("placeholderLine") },
                handlers,
            }),
            content: richToProseMirror(mount.doc),
            editable: false,
            immediatelyRender: true,
            shouldRerenderOnTransaction: false,
            editorProps: {
                attributes: {
                    class: cn(mount.classes.root),
                    dir,
                    lang: mount.docLocale,
                    "data-cmp-rich-editor": "",
                    "aria-label": t("label"),
                    spellcheck: "true",
                },
                transformPastedHTML: cleanPastedHtml,
                transformPastedText: cleanPastedText,
                handlePaste: () => {
                    markStep();
                    return false;
                },
            },
            onUpdate: () => schedule(),
            onBlur: ({ event }) => {
                const next = event.relatedTarget;
                if (next instanceof Element && next.closest("[data-cmp-rich-chrome]")) return;
                if (linkPending.current) return;
                if (pending(linkGrace.current)) {
                    requestAnimationFrame(() => editor?.commands.focus());
                    return;
                }
                flush();
                richBus.stop(key);
            },
        },
        [classesKey],
    );

    const view = useEditorState({ editor, selector: ({ editor: instance }) => (instance ? readView(instance) : null) });
    /** Counts and the first problem, for the status pill (one conversion per document state). */
    const output = useEditorState({
        editor,
        selector: ({ editor: instance }) => (instance && rule && editing ? outputOf(instance, rule) : null),
        equalityFn: (a, b) => a === b,
    });

    const flush = () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        if (!editor || !rule || !editor.isEditable) return;
        const out = outputOf(editor, rule);
        if (out.issue) return;
        const last = sent.current.at(-1);
        if (last !== undefined ? sameJson(out.doc, last) : sameJson(out.doc, mount.doc)) return;
        sent.current = [...sent.current, out.doc].slice(-12);
        const split = key.lastIndexOf(":");
        post({
            kind: "rich-commit",
            id: key.slice(0, split),
            field: key.slice(split + 1),
            locale,
            doc: out.doc as never,
            ...(boundary.current ? { boundary: true } : {}),
        });
        boundary.current = false;
    };
    /** Commits what was typed so far, so the change that follows is an undo step of its own. */
    const markStep = () => {
        flush();
        boundary.current = true;
    };
    const schedule = () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(flush, COMMIT_MS);
    };

    /** A value from the shell: an echo of what was sent is skipped; anything else is adopted, caret kept. */
    useEffect(() => {
        if (!editor) return;
        const echo = sent.current.findIndex((doc) => sameJson(doc, mount.doc));
        if (echo >= 0) {
            sent.current = sent.current.slice(echo + 1);
            return;
        }
        const current = rule ? outputOf(editor, rule).doc : null;
        if (rule && sameJson(current, mount.doc)) return;
        const { from, to } = editor.state.selection;
        editor.commands.setContent(richToProseMirror(mount.doc), { emitUpdate: false });
        const size = editor.state.doc.content.size;
        if (editor.isEditable) editor.commands.setTextSelection({ from: Math.min(from, size), to: Math.min(to, size) });
    }, [editor, mount.doc, rule]);

    /** Start / stop writing; a start puts the caret where the click landed. */
    const seq = mount.editing?.seq ?? 0;
    const point = mount.editing?.point ?? null;
    useEffect(() => {
        if (!editor) return;
        if (!editing) {
            if (editor.isEditable) {
                flush();
                /** What stays on the page is the stored text (empty lines and edge spaces tidied), exactly what shoppers get. */
                const out = rule ? outputOf(editor, rule) : null;
                if (out && !out.issue) editor.commands.setContent(richToProseMirror(out.doc), { emitUpdate: false });
                editor.setEditable(false, false);
                if (editor.view.dom.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
            }
            return;
        }
        editor.setEditable(true, false);
        sent.current = [];
        const frame = requestAnimationFrame(() => {
            const at = point ? editor.view.posAtCoords({ left: point.x, top: point.y }) : null;
            editor
                .chain()
                .focus(at ? at.pos : "end", { scrollIntoView: !point })
                .run();
        });
        return () => cancelAnimationFrame(frame);
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- runs per start (seq), not per render; flush reads refs
    }, [editor, editing, seq]);

    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current);
        },
        [],
    );

    /** The link picker's answer (it opens in the shell). */
    useEffect(() => {
        if (!editor || !linkAnswer || linkAnswer.key !== key) return;
        const range = linkPending.current;
        linkPending.current = null;
        if (!range) return;
        linkGrace.current = Date.now() + 800;
        if (linkAnswer.action !== "cancel") markStep();
        let chain = editor.chain().focus().setTextSelection(range);
        if (linkAnswer.action === "remove") chain = chain.extendMarkRange("link").unsetLink();
        if (linkAnswer.action === "set" && linkAnswer.link) {
            const coerced = coerceLink(linkAnswer.link);
            const link = coerced.ok ? coerced.link : null;
            if (link) {
                const href = stableHref(link) ?? (link.kind === "url" ? link.href : "#");
                const attrs = { href, link } as never;
                if (range.from === range.to && !editor.isActive("link")) {
                    chain = chain.insertContent({
                        type: "text",
                        text: linkAnswer.label || href,
                        marks: [{ type: "link", attrs: { href, link } }],
                    });
                } else chain = chain.extendMarkRange("link").setLink(attrs);
            }
        }
        chain.run();
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- one answer per seq
    }, [linkAnswer?.seq]);

    const requestLink = (): boolean => {
        if (!editor || !editor.isEditable) return false;
        const { from, to } = editor.state.selection;
        linkPending.current = { from, to };
        const raw = editor.getAttributes("link") as { link?: unknown; href?: unknown };
        const current: LinkValue | null = (() => {
            const structured = coerceLink(raw.link);
            if (structured.ok && structured.link) return structured.link;
            const fromHref = typeof raw.href === "string" ? coerceLink(raw.href) : null;
            return fromHref?.ok ? fromHref.link : null;
        })();
        post({ kind: "rich-link", key, box: selectionBox(editor), link: current });
        return true;
    };

    /** The block menu ("/"): open while a slash query sits at the caret and the merchant has not dismissed it. */
    const [dismissed, setDismissed] = useState<number | null>(null);
    const label = (choice: BlockChoice) => t(`blocks.${choice}`);
    const slash = view?.editable && view.focused ? view.slash : null;
    const menuOpen = slash !== null && dismissed !== slash.start;
    const choices = useMemo(() => (slash ? filterChoices(slash.query, label) : []), [slash?.query]); // oxlint-disable-line react-hooks/exhaustive-deps -- label is stable per locale
    /** The highlighted choice belongs to one query: a new query starts at the top. */
    const menuKey = slash ? `${slash.start}:${slash.query}` : "";
    const [menu, setMenu] = useState({ at: "", index: 0 });
    const menuIndex = menu.at === menuKey ? menu.index : 0;
    const setMenuIndex = (index: number) => setMenu({ at: menuKey, index });
    const active = Math.min(menuIndex, Math.max(0, choices.length - 1));

    useLayoutEffect(() => {
        handlers.current = {
            onHistory: (action) => {
                if (!editor?.isEditable) return false;
                flush();
                sent.current = [];
                post({ kind: "rich-history", action });
                return true;
            },
            onLink: requestLink,
            onEscape: () => {
                if (menuOpen && slash) {
                    setDismissed(slash.start);
                    return true;
                }
                if (!editor?.isEditable) return false;
                flush();
                richBus.stop(key);
                return true;
            },
            onMenuKey: (pressed) => {
                if (!menuOpen || !editor) return false;
                if (pressed === "ArrowDown") setMenuIndex((active + 1) % Math.max(1, choices.length));
                else if (pressed === "ArrowUp") setMenuIndex((active - 1 + choices.length) % Math.max(1, choices.length));
                else {
                    const choice = choices[active];
                    if (!choice) return false;
                    markStep();
                    applyChoice(editor, choice, slash);
                }
                return true;
            },
        };
    });

    /** Fixed chrome is placed from the selection's live box: re-render it on scroll and resize. */
    useViewportTick(editing);

    if (!editor) return null;
    const writing = editing && view?.editable === true;
    const showBar = writing && view.focused && !view.slash && (!view.empty || view.link);
    const showPlus = writing && view.focused && view.blankLine && !view.slash;
    const missingOwn = locale === "en" && ownDoc(mount.value, "en") === null && ownDoc(mount.value, "fa") !== null;
    const counts = output?.counts;
    const max = rule?.maxChars ?? 0;
    const nf = new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US");
    const finish = () => {
        flush();
        richBus.stop(key);
    };
    /**
     * The only status the writer shows on the page: a problem, the cap once the text is close to it, or
     * (English) that shoppers still read the Persian text. Quiet, under the text, never over content.
     */
    const nearCap = counts !== undefined && max > 0 && counts.chars >= max * 0.9;
    const note = !writing ? null : output?.issue ? (
        <p className="cmp-rw-note" data-tone="danger" role="alert">
            {issues.has(output.issue.code) ? issues(output.issue.code, { max, min: 0 }) : issues("generic")}
        </p>
    ) : nearCap ? (
        <p className="cmp-rw-note" data-tone="warning">
            {t("nearLimit", { chars: nf.format(counts.chars), max: nf.format(max) })}
        </p>
    ) : missingOwn && counts?.chars === 0 ? (
        <p className="cmp-rw-note">{t("fallbackNote")}</p>
    ) : null;

    return (
        <>
            {createPortal(
                <>
                    <EditorContent editor={editor} />
                    {note}
                </>,
                mount.slot,
            )}
            {writing
                ? createPortal(
                      <div data-cmp-rich-chrome="" dir={locale === "en" ? "ltr" : "rtl"} lang={locale}>
                          {showBar ? (
                              <SelectionBar
                                  editor={editor}
                                  view={view}
                                  onLink={requestLink}
                                  onStep={markStep}
                                  onDone={finish}
                                  label={t}
                              />
                          ) : null}
                          {menuOpen ? (
                              <BlockMenu
                                  editor={editor}
                                  choices={choices}
                                  active={active}
                                  title={t("menuTitle")}
                                  hint={(choice) => t("blockHint", { keys: CHOICE_HINT[choice] })}
                                  emptyLabel={t("menuEmpty")}
                                  label={label}
                                  onHover={setMenuIndex}
                                  onPick={(choice) => {
                                      markStep();
                                      applyChoice(editor, choice, slash);
                                  }}
                              />
                          ) : null}
                          {showPlus ? <PlusButton editor={editor} dir={dir} label={t("addBlock")} /> : null}
                      </div>,
                      document.body,
                  )
                : null}
        </>
    );
}

function BarButton({
    label,
    pressed,
    onPress,
    children,
}: {
    label: string;
    pressed?: boolean;
    onPress: () => void;
    children: ReactNode;
}) {
    return (
        <Toolbar.Button
            className="cmp-rw-btn"
            aria-label={label}
            title={label}
            aria-pressed={pressed}
            onMouseDown={keepFocus}
            onClick={onPress}
        >
            {children}
        </Toolbar.Button>
    );
}

function SelectionBar({
    editor,
    view,
    onLink,
    onStep,
    onDone,
    label,
}: {
    editor: Editor;
    view: WriterView;
    onLink: () => void;
    /** Called before a format or block change (its own undo step). */
    onStep: () => void;
    /** Ends writing (also Esc, or a click outside the text). */
    onDone: () => void;
    label: (key: string) => string;
}) {
    const act = (run: () => void) => () => {
        onStep();
        run();
    };
    const heading = view.block === "h2" || view.block === "h3";
    const position = place(selectionBox(editor), heading ? barSize(6, 1) : barSize(9, 2));
    return (
        <Toolbar.Root className="cmp-rw-bar" aria-label={label("toolbar")} style={{ top: position.top, left: position.left }}>
            {heading ? null : (
                <>
                    <BarButton
                        label={label("bold")}
                        pressed={view.bold}
                        onPress={act(() => editor.chain().focus().toggleBold().run())}
                    >
                        <Bold aria-hidden="true" />
                    </BarButton>
                    <BarButton
                        label={label("italic")}
                        pressed={view.italic}
                        onPress={act(() => editor.chain().focus().toggleItalic().run())}
                    >
                        <Italic aria-hidden="true" />
                    </BarButton>
                    <BarButton label={label("link")} pressed={view.link} onPress={onLink}>
                        <Link2 aria-hidden="true" />
                    </BarButton>
                    <Toolbar.Separator className="cmp-rw-sep" />
                </>
            )}
            {(["h2", "h3", "ul", "ol", "quote"] as const).map((choice) => {
                const Icon = CHOICE_ICON[choice];
                return (
                    <BarButton
                        key={choice}
                        label={label(`blocks.${choice}`)}
                        pressed={view.block === choice}
                        onPress={act(() => toggleBlock(editor, choice))}
                    >
                        <Icon aria-hidden="true" />
                    </BarButton>
                );
            })}
            <Toolbar.Separator className="cmp-rw-sep" />
            <BarButton label={label("doneHint")} onPress={onDone}>
                <Check aria-hidden="true" />
            </BarButton>
        </Toolbar.Root>
    );
}

function BlockMenu({
    editor,
    choices,
    active,
    title,
    hint,
    emptyLabel,
    label,
    onHover,
    onPick,
}: {
    editor: Editor;
    choices: readonly BlockChoice[];
    active: number;
    title: string;
    /** The Markdown shortcut of a choice, as a tooltip. */
    hint: (choice: BlockChoice) => string;
    emptyLabel: string;
    label: (choice: BlockChoice) => string;
    onHover: (index: number) => void;
    onPick: (choice: BlockChoice) => void;
}) {
    /** Under the caret's line (never over it), aligned with the line's start; above it near the bottom. */
    const caret = editor.view.coordsAtPos(editor.state.selection.from);
    const line = editor.view.domAtPos(editor.state.selection.from).node;
    const block = (line instanceof Element ? line : line.parentElement)?.closest("p, h2, h3, li") ?? editor.view.dom;
    const lineBox = block.getBoundingClientRect();
    const height = Math.min(280, 8 + Math.max(1, choices.length) * 34);
    const below = Math.max(caret.bottom, lineBox.top + Math.min(lineBox.height, caret.bottom - lineBox.top)) + 6;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, caret.top - 6 - height) : below;
    const width = 208;
    const rtl = getComputedStyle(editor.view.dom).direction === "rtl";
    const start = rtl ? lineBox.right - width : lineBox.left;
    const left = Math.min(Math.max(8, start), window.innerWidth - width - 8);
    const listId = `cmp-rw-menu-${editor.instanceId}`;
    return (
        <div className="cmp-rw-menu" style={{ top, left }} role="listbox" id={listId} aria-label={title}>
            {choices.length === 0 ? <div className="cmp-rw-empty">{emptyLabel}</div> : null}
            {choices.map((choice, index) => {
                const Icon = CHOICE_ICON[choice];
                return (
                    <button
                        key={choice}
                        type="button"
                        role="option"
                        aria-selected={index === active}
                        data-active={index === active ? "" : undefined}
                        className="cmp-rw-item"
                        onMouseDown={keepFocus}
                        onMouseEnter={() => onHover(index)}
                        onClick={() => onPick(choice)}
                        title={CHOICE_HINT[choice] ? hint(choice) : undefined}
                    >
                        <Icon aria-hidden="true" />
                        <span>{label(choice)}</span>
                    </button>
                );
            })}
        </div>
    );
}

function PlusButton({ editor, dir, label }: { editor: Editor; dir: "rtl" | "ltr"; label: string }) {
    const caret = editor.view.coordsAtPos(editor.state.selection.from);
    const root = editor.view.dom.getBoundingClientRect();
    const size = 24;
    const top = caret.top + (caret.bottom - caret.top) / 2 - size / 2;
    const left = dir === "rtl" ? root.right + 8 : root.left - size - 8;
    /** Only in a real gutter beside the text; with none, the line's placeholder ("type /") is the hint. */
    if (left < 4 || left + size > window.innerWidth - 4) return null;
    return (
        <button
            type="button"
            className="cmp-rw-plus"
            style={{ top, left }}
            aria-label={label}
            title={label}
            onMouseDown={keepFocus}
            onClick={() => editor.chain().focus().insertContent("/").run()}
        >
            <Plus aria-hidden="true" />
        </button>
    );
}
