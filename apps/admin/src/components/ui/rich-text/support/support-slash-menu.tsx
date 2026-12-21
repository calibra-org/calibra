"use client";

import { foldSearchText, searchTokens } from "@raayti/links";
import { type Editor, posToDOMRect, useEditorState } from "@tiptap/react";
import { useTranslations } from "next-intl";
import { type ComponentType, type MouseEvent, useEffect, useLayoutEffect, useMemo, useState } from "react";

import { MENU_ITEM_CLASS } from "#/components/ui/menu-item";
import { Bug, CodeXml, List, ListOrdered, PilcrowLeft, PilcrowRight, Quote } from "#/icons";
import { lightDocToJson } from "#/lib/support/light-doc";

import { type SlashHandlers, slashMenuKey, type SlashState } from "../core/slash";
import { setBlockDirection } from "../presets/support";

export const SUPPORT_SLASH_IDS = ["bulletList", "orderedList", "quote", "codeBlock", "bugReport", "rtl", "ltr"] as const;
export type SupportSlashId = (typeof SUPPORT_SLASH_IDS)[number];

interface SupportSlashItem {
    id: SupportSlashId;
    /** Words that find it whatever the interface language (`/list`, `/کد`). */
    aliases: readonly string[];
    shortcut?: string;
    icon: ComponentType<{ "aria-hidden"?: boolean | "true"; className?: string }>;
}

/** The support editor's `/` menu, in display order. */
export const SUPPORT_SLASH_ITEMS: readonly SupportSlashItem[] = [
    { id: "bulletList", aliases: ["ul", "list", "bullet", "فهرست", "لیست"], shortcut: "-", icon: List },
    { id: "orderedList", aliases: ["ol", "numbered", "number", "فهرست", "شماره"], shortcut: "1.", icon: ListOrdered },
    { id: "quote", aliases: ["quote", "blockquote", "نقل", "قول"], shortcut: ">", icon: Quote },
    { id: "codeBlock", aliases: ["code", "pre", "json", "log", "کد", "لاگ"], shortcut: "```", icon: CodeXml },
    { id: "bugReport", aliases: ["bug", "report", "template", "خطا", "باگ", "گزارش", "قالب"], icon: Bug },
    { id: "rtl", aliases: ["rtl", "right", "persian", "راست", "فارسی", "جهت"], icon: PilcrowLeft },
    { id: "ltr", aliases: ["ltr", "left", "english", "چپ", "انگلیسی", "جهت"], icon: PilcrowRight },
];

/** The items a query finds: every folded word must start a name or a word in one (Persian-aware). */
export function filterSupportSlash(query: string, label: (id: SupportSlashId) => string): SupportSlashItem[] {
    const tokens = searchTokens(query);
    if (tokens.length === 0) return [...SUPPORT_SLASH_ITEMS];
    return SUPPORT_SLASH_ITEMS.filter((item) => {
        const names = [foldSearchText(label(item.id)), ...item.aliases.map(foldSearchText)];
        return tokens.every((token) => names.some((name) => name.split(" ").some((word) => word.startsWith(token))));
    });
}

/** The bug report's lines as bold labels, each followed by a space to type after. */
function bugReportJson(template: string) {
    const lines = template.split("\n").filter((line) => line.trim() !== "");
    return lightDocToJson(
        lines.map((line) => ({ type: "paragraph", lines: [[{ text: line.trim(), bold: true }, { text: " " }]] })),
    );
}

/** Applies a choice where the `/query` was typed. */
function runSupportSlash(editor: Editor, id: SupportSlashId, slash: SlashState, bugTemplate: string): void {
    editor
        .chain()
        .focus()
        .deleteRange({ from: slash.from, to: slash.from + 1 + slash.query.length })
        .setMeta(slashMenuKey, { close: true })
        .run();
    switch (id) {
        case "bulletList":
            if (!editor.isActive("bulletList")) editor.chain().focus().toggleBulletList().run();
            return;
        case "orderedList":
            if (!editor.isActive("orderedList")) editor.chain().focus().toggleOrderedList().run();
            return;
        case "quote":
            if (!editor.isActive("blockquote")) editor.chain().focus().toggleBlockquote().run();
            return;
        case "codeBlock":
            editor.chain().focus().setCodeBlock().run();
            return;
        case "bugReport":
            editor.chain().focus().insertContent(bugReportJson(bugTemplate)).run();
            return;
        case "rtl":
        case "ltr":
            setBlockDirection(editor, id);
            return;
    }
}

/** Keeps the focus in the text when an option is pressed. */
function keepFocus(event: MouseEvent) {
    event.preventDefault();
}

const MENU_WIDTH = 240;
const ROW = 32;

export interface SupportSlashMenuProps {
    editor: Editor;
    /** The positioned box around the text (the editor frame). */
    container: HTMLElement;
    /** Filled by the menu so the plugin's keys reach it. */
    handlersRef: { current: SlashHandlers };
    /** The bug report's labels, one per line. */
    bugTemplate: string;
}

/**
 * The support editor's `/` menu: a panel under the `/` (never a popover, so the focus stays in the
 * text), driven by the shared slash plugin (`core/slash.ts`): ↑ ↓ move, Enter or Tab apply, Esc
 * closes. Lists, quote and code block, the bug report's labels, and the block's direction. The text
 * box carries `aria-controls` / `aria-activedescendant` for the highlighted option.
 */
export function SupportSlashMenu({ editor, container, handlersRef, bugTemplate }: SupportSlashMenuProps) {
    const t = useTranslations("Support.editor.slash");
    const slash = useEditorState({
        editor,
        selector: ({ editor: instance }): SlashState => {
            const state = slashMenuKey.getState(instance.state) ?? { active: false, from: 0, query: "" };
            return instance.isEditable ? state : { ...state, active: false };
        },
    });
    const open = slash?.active === true;
    const query = slash?.query ?? "";
    const label = (id: SupportSlashId) => t(`items.${id}`);
    const found = useMemo(
        () => (open ? filterSupportSlash(query, label) : []),
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- label follows `t`, stable per locale
        [open, query, t],
    );

    const menuKey = open ? `${slash?.from}:${query}` : "";
    const [highlight, setHighlight] = useState({ at: "", index: 0 });
    const index = highlight.at === menuKey ? Math.min(highlight.index, Math.max(0, found.length - 1)) : 0;
    const listId = `raayti-support-slash-${editor.instanceId}`;
    const optionId = (id: SupportSlashId) => `${listId}-${id}`;
    const active = found[index];

    const apply = (item: SupportSlashItem) => {
        const state = slashMenuKey.getState(editor.state);
        if (state?.active) runSupportSlash(editor, item.id, state, bugTemplate);
    };

    useLayoutEffect(() => {
        handlersRef.current = {
            hasMatch: (next) => filterSupportSlash(next, label).length > 0,
            onKey: (key) => {
                if (!open || found.length === 0) return false;
                if (key === "ArrowDown") setHighlight({ at: menuKey, index: (index + 1) % found.length });
                else if (key === "ArrowUp") setHighlight({ at: menuKey, index: (index - 1 + found.length) % found.length });
                else if (active !== undefined) apply(active);
                return true;
            },
        };
    });

    const activeId = active === undefined ? null : optionId(active.id);
    useEffect(() => {
        const dom = editor.view.dom;
        if (!open) return;
        dom.setAttribute("aria-controls", listId);
        if (activeId === null) dom.removeAttribute("aria-activedescendant");
        else dom.setAttribute("aria-activedescendant", activeId);
        return () => {
            dom.removeAttribute("aria-controls");
            dom.removeAttribute("aria-activedescendant");
        };
    }, [editor, open, listId, activeId]);

    if (!open || slash === undefined) return null;

    /** Under the `/`'s line at the text's logical start, above it when the window has no room below. */
    const caret = posToDOMRect(editor.view, slash.from, slash.from);
    const box = container.getBoundingClientRect();
    const height = 12 + Math.max(1, found.length) * ROW + 24;
    const below = caret.bottom + 6;
    const top = below + height > window.innerHeight - 8 ? caret.top - 6 - height : below;
    const rtl = getComputedStyle(editor.view.dom).direction === "rtl";
    const start = rtl ? caret.right - MENU_WIDTH : caret.left;
    const left = Math.min(Math.max(0, start - box.left), Math.max(0, box.width - MENU_WIDTH));

    return (
        <div
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a non-modal list driven by the text box's aria-activedescendant; a native select would take the focus
            role="listbox"
            tabIndex={-1}
            id={listId}
            aria-label={t("label")}
            onMouseDown={keepFocus}
            style={{ top: top - box.top, left, width: MENU_WIDTH }}
            className="absolute z-30 overflow-hidden rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-popover"
        >
            {found.length === 0 ? <div className="px-2 py-1.5 text-meta text-muted-foreground">{t("empty")}</div> : null}
            {found.map((item) => {
                const Icon = item.icon;
                const selected = item === active;
                return (
                    <button
                        type="button"
                        tabIndex={-1}
                        key={item.id}
                        id={optionId(item.id)}
                        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an option of the listbox above; keys stay in the text box, which names it through aria-activedescendant
                        role="option"
                        aria-selected={selected}
                        data-highlighted={selected ? "" : undefined}
                        className={MENU_ITEM_CLASS}
                        onMouseEnter={() => setHighlight({ at: menuKey, index: found.indexOf(item) })}
                        onClick={() => apply(item)}
                    >
                        <Icon aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{label(item.id)}</span>
                        {item.shortcut !== undefined && (
                            <bdi dir="ltr" className="font-mono text-faint text-micro">
                                {item.shortcut}
                            </bdi>
                        )}
                    </button>
                );
            })}
            <div className="border-border-subtle border-t px-2 pt-1.5 pb-0.5 text-micro text-muted-foreground">{t("footer")}</div>
        </div>
    );
}
