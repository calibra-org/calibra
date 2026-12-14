"use client";

import { type Editor, posToDOMRect, useEditorState } from "@tiptap/react";
import { useTranslations } from "next-intl";
import { type ComponentType, type MouseEvent, useEffect, useLayoutEffect, useMemo, useState } from "react";

import { MENU_ITEM_CLASS, MENU_LABEL_CLASS } from "#/components/ui/menu-item";
import {
    AlertTriangle,
    CodeXml,
    Heading2,
    Heading3,
    Heading4,
    ImagePlus,
    Images,
    Info,
    LayoutGrid,
    List,
    ListOrdered,
    ListTree,
    Minus,
    MousePointerClick,
    Pilcrow,
    Quote,
    ShoppingBag,
    SquarePlay,
    Table,
} from "#/icons";

import {
    filterSlashItems,
    recentSlashItems,
    runSlashItem,
    SLASH_GROUPS,
    SLASH_ITEMS,
    type SlashActions,
    type SlashGroup,
    type SlashHandlers,
    type SlashItem,
    type SlashItemId,
    type SlashState,
    slashItemAvailable,
    slashMenuKey,
} from "./slash-menu";

export const SLASH_ICONS: Record<SlashItemId, ComponentType<{ "aria-hidden"?: boolean | "true"; className?: string }>> = {
    paragraph: Pilcrow,
    h2: Heading2,
    h3: Heading3,
    h4: Heading4,
    bulletList: List,
    orderedList: ListOrdered,
    quote: Quote,
    codeBlock: CodeXml,
    image: ImagePlus,
    gallery: Images,
    embed: SquarePlay,
    productCard: ShoppingBag,
    productGrid: LayoutGrid,
    button: MousePointerClick,
    callout: Info,
    warning: AlertTriangle,
    divider: Minus,
    table: Table,
    toc: ListTree,
};

/** Keeps the focus in the text when an option is pressed. */
function keepFocus(event: MouseEvent) {
    event.preventDefault();
}

const MENU_WIDTH = 256;
const MENU_MAX_HEIGHT = 320;

/** One section of the open menu: the recent picks, a group, or (while filtering) the ranked results. */
interface Section {
    key: "recent" | SlashGroup | "results";
    items: SlashItem[];
}

/** The sections to show: by group (recent picks first) for an empty query, one ranked list otherwise. */
export function slashSections(query: string, found: readonly SlashItem[], recent: readonly SlashItemId[]): Section[] {
    if (query.trim() !== "") return found.length === 0 ? [] : [{ key: "results", items: [...found] }];
    const used = found.filter((item) => recent.includes(item.id));
    const rest = found.filter((item) => !recent.includes(item.id));
    const sections: Section[] = used.length > 0 ? [{ key: "recent", items: used }] : [];
    for (const group of SLASH_GROUPS) {
        const items = rest.filter((item) => item.group === group);
        if (items.length > 0) sections.push({ key: group, items });
    }
    return sections;
}

export interface SlashMenuViewProps {
    editor: Editor;
    /** The positioned box around the text (the frame's overlay root). */
    container: HTMLElement;
    /** Filled by the view so the plugin's keys reach it. */
    handlersRef: { current: SlashHandlers };
    actions: SlashActions;
}

/**
 * The block menu's list (ported from the Composer writer's non-modal list): a panel under the `/`,
 * never a popover, so the focus stays in the text. The text box carries `aria-controls` and
 * `aria-activedescendant` for the highlighted option; ↑ ↓ move, Enter or Tab apply, Esc closes
 * (the plugin, `slash-menu.ts`, routes those keys here). Grouped «متن», «رسانه», «فروشگاه»,
 * «ساختار» with the recently used first; a query shows one ranked list.
 */
export function SlashMenuView({ editor, container, handlersRef, actions }: SlashMenuViewProps) {
    const t = useTranslations("RichTextEditor.slash");
    const slash = useEditorState({
        editor,
        selector: ({ editor: instance }): SlashState & { available: string } => {
            const state = slashMenuKey.getState(instance.state) ?? { active: false, from: 0, query: "" };
            if (!state.active || !instance.isEditable) return { ...state, active: false, available: "" };
            const available = SLASH_ITEMS.filter((item) => slashItemAvailable(item, instance.state)).map((item) => item.id);
            return { ...state, available: available.join(",") };
        },
    });
    const open = slash?.active === true;
    const query = slash?.query ?? "";
    const label = (id: SlashItemId) => t(`items.${id}`);

    const sections = useMemo(() => {
        if (!open) return [];
        const allowed = new Set(slash?.available.split(","));
        const items = SLASH_ITEMS.filter((item) => allowed.has(item.id));
        const recent = recentSlashItems();
        return slashSections(query, filterSlashItems(query, items, label, recent), recent);
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- label follows `t`, stable per locale
    }, [open, query, slash?.available, t]);
    const flat = useMemo(() => sections.flatMap((section) => section.items), [sections]);

    /** The highlighted option belongs to one query: a new query starts at the top. */
    const menuKey = open ? `${slash?.from}:${query}` : "";
    const [highlight, setHighlight] = useState({ at: "", index: 0 });
    const index = highlight.at === menuKey ? Math.min(highlight.index, Math.max(0, flat.length - 1)) : 0;
    const listId = `raayti-slash-${editor.instanceId}`;
    const optionId = (id: SlashItemId) => `${listId}-${id}`;
    const active = flat[index];

    const apply = (item: SlashItem) => {
        const state = slashMenuKey.getState(editor.state);
        if (state?.active) runSlashItem(editor, item.id, state, actions);
    };

    useLayoutEffect(() => {
        handlersRef.current = {
            hasMatch: (next) => filterSlashItems(next, SLASH_ITEMS, label).length > 0,
            onKey: (key) => {
                if (!open || flat.length === 0) return false;
                if (key === "ArrowDown") setHighlight({ at: menuKey, index: (index + 1) % flat.length });
                else if (key === "ArrowUp") setHighlight({ at: menuKey, index: (index - 1 + flat.length) % flat.length });
                else if (active !== undefined) apply(active);
                return true;
            },
        };
    });

    /** The text box points at the list and its highlighted option while the menu is open. */
    const activeId = active === undefined ? null : optionId(active.id);
    useEffect(() => {
        const dom = editor.view.dom;
        if (!open) return;
        dom.setAttribute("aria-controls", listId);
        if (activeId === null) dom.removeAttribute("aria-activedescendant");
        else dom.setAttribute("aria-activedescendant", activeId);
        document.getElementById(activeId ?? "")?.scrollIntoView({ block: "nearest" });
        return () => {
            dom.removeAttribute("aria-controls");
            dom.removeAttribute("aria-activedescendant");
        };
    }, [editor, open, listId, activeId]);

    if (!open || slash === undefined) return null;

    /** Under the `/`'s line at the text's logical start, above it when the window has no room below. */
    const caret = posToDOMRect(editor.view, slash.from, slash.from);
    const box = container.getBoundingClientRect();
    const height = Math.min(MENU_MAX_HEIGHT, 16 + Math.max(1, flat.length) * 32 + sections.length * 28);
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
            style={{ top: top - box.top, left, width: MENU_WIDTH, maxHeight: MENU_MAX_HEIGHT }}
            className="absolute z-20 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-popover"
        >
            {flat.length === 0 ? <div className="px-2 py-1.5 text-meta text-muted-foreground">{t("empty")}</div> : null}
            {sections.map((section) => (
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a labelled section of the listbox above; an optgroup only works inside a select
                <div key={section.key} role="group" aria-labelledby={`${listId}-${section.key}`}>
                    <div id={`${listId}-${section.key}`} className={MENU_LABEL_CLASS}>
                        {t(`groups.${section.key}`)}
                    </div>
                    {section.items.map((item) => {
                        const Icon = SLASH_ICONS[item.id];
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
                                onMouseEnter={() => setHighlight({ at: menuKey, index: flat.indexOf(item) })}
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
                </div>
            ))}
        </div>
    );
}
