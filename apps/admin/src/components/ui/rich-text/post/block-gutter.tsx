"use client";

import type { Command } from "@tiptap/pm/state";
import { type Editor, useEditorState } from "@tiptap/react";
import { useTranslations } from "next-intl";
import { type MouseEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
} from "#/components/ui/dropdown-menu";
import { ArrowDown, ArrowUp, Copy, GripVertical, Plus, RefreshCw, Trash2 } from "#/icons";
import { MD_UP_QUERY } from "#/lib/use-media-query";
import { cn } from "#/lib/utils";

import { blockHandleKey, endBlockDrag, setHoveredBlock, startBlockDrag } from "./block-handle";
import { deleteBlock, duplicateBlock, moveBlock, topBlockAt, turnInto, turnIntoTargets, type TurnIntoTarget } from "./block-move";
import { openSlashMenu, type SlashItemId, slashMenuKey } from "./slash-menu";
import { SLASH_ICONS } from "./slash-menu-view";

/** What the editor's key map reaches in the gutter (read through a ref). */
export interface GutterHandlers {
    /** `Mod+/`: opens the block menu on the caret's block. `true` when it opened. */
    openMenu: () => boolean;
}

/** «تبدیل به» names a kind the way the slash menu does. */
const TARGET_ITEM: Record<TurnIntoTarget, SlashItemId> = {
    paragraph: "paragraph",
    h2: "h2",
    h3: "h3",
    h4: "h4",
    bulletList: "bulletList",
    orderedList: "orderedList",
    blockquote: "quote",
    codeBlock: "codeBlock",
    callout: "callout",
};

/**
 * The gutter's width (two 24px buttons and the gap); the post body's start padding (3.5rem) leaves
 * room for it. Below `md` the padding is 2rem, so the two buttons stack in one 24px column.
 */
const GUTTER_WIDTH = 50;
const GUTTER_WIDTH_NARROW = 24;
const WIDE_QUERY = MD_UP_QUERY;
const GUTTER_GAP = 2;
const BUTTON_CLASS =
    "flex size-6 items-center justify-center rounded-md text-faint hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4";

function keepFocus(event: MouseEvent) {
    event.preventDefault();
}

/** Re-renders on a window resize (the gutter is placed from live boxes). */
function useResizeTick(): void {
    const [, setTick] = useState(0);
    useEffect(() => {
        const onResize = () => setTick((tick) => tick + 1);
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, []);
}

export interface BlockGutterProps {
    editor: Editor;
    /** The positioned box around the text (the frame's overlay root). */
    container: HTMLElement;
    dir: "ltr" | "rtl";
    /** Filled by the gutter so the editor's `Mod+/` reaches it. */
    handlersRef: { current: GutterHandlers };
}

/**
 * The gutter beside the block under the pointer, at the text's logical start (the right in
 * Persian): «+» opens the slash menu in a new line after the block (or in the caret's empty line,
 * where it also shows without a pointer), and the «⋮⋮» handle drags the block (ProseMirror moves it
 * on the drop) or, clicked, opens the block menu: «تبدیل به», «تکثیر», moves up and down, «حذف».
 * `Mod+/` opens the same menu on the caret's block. On touch the handle only opens the menu.
 */
export function BlockGutter({ editor, container, dir, handlersRef }: BlockGutterProps) {
    const t = useTranslations("RichTextEditor");
    const handleRef = useRef<HTMLButtonElement>(null);
    /** The block the menu acts on: kept until the menu has finished closing, so its items never change mid-exit. */
    const [menu, setMenu] = useState<number | null>(null);
    const [menuOpen, setMenuOpen] = useState(false);
    const openMenuAt = (pos: number) => {
        setMenu(pos);
        setMenuOpen(true);
    };
    useResizeTick();

    const view = useEditorState({
        editor,
        selector: ({ editor: instance }) => {
            const { state } = instance;
            const { $from, empty } = state.selection;
            const blank =
                instance.isFocused && empty && $from.depth === 1 && $from.parent.type.name === "paragraph"
                    ? $from.parent.content.size === 0
                    : false;
            return {
                editable: instance.isEditable,
                hover: blockHandleKey.getState(state) ?? null,
                blank: blank ? $from.before() : null,
                slash: slashMenuKey.getState(state)?.active === true,
            };
        },
    });

    useLayoutEffect(() => {
        handlersRef.current = {
            openMenu: () => {
                if (!editor.isEditable) return false;
                const block = topBlockAt(editor.state.doc, editor.state.selection.from);
                if (block === null) return false;
                openMenuAt(block.pos);
                return true;
            },
        };
    });

    useEffect(() => {
        const onLeave = () => {
            if (!editor.isDestroyed) setHoveredBlock(editor.view, null);
        };
        container.addEventListener("mouseleave", onLeave);
        return () => container.removeEventListener("mouseleave", onLeave);
    }, [container, editor]);

    const target = menu ?? (view?.slash ? null : (view?.hover ?? view?.blank ?? null));
    const block = target === null ? null : topBlockAt(editor.state.doc, target);
    const dom = block === null || block.pos !== target ? null : editor.view.nodeDOM(block.pos);
    if (view === undefined || !view.editable || block === null || !(dom instanceof HTMLElement)) return null;

    const rect = dom.getBoundingClientRect();
    const box = container.getBoundingClientRect();
    /** Re-read on every render: the resize tick re-renders the gutter when the window crosses `md`. */
    const wide = typeof window.matchMedia !== "function" || window.matchMedia(WIDE_QUERY).matches;
    const width = wide ? GUTTER_WIDTH : GUTTER_WIDTH_NARROW;
    const left = dir === "rtl" ? rect.right - box.left + GUTTER_GAP : rect.left - box.left - GUTTER_GAP - width;
    const top = rect.top - box.top + Math.max(0, (Math.min(rect.height, 28) - 24) / 2);
    const pos = block.pos;
    const targets = turnIntoTargets(block.node);
    const last = editor.state.doc.childCount - 1;

    const run = (command: Command) => {
        command(editor.state, editor.view.dispatch);
        editor.view.focus();
    };

    return (
        <div
            className={cn("absolute z-10 flex items-center gap-0.5", !wide && "flex-col")}
            style={{ top, left, width }}
            data-block-gutter=""
        >
            <button
                type="button"
                className={BUTTON_CLASS}
                aria-label={t("gutter.add")}
                title={t("gutter.add")}
                onMouseDown={keepFocus}
                onClick={() => openSlashMenu(editor.view, pos)}
            >
                <Plus aria-hidden="true" />
            </button>
            <button
                ref={handleRef}
                type="button"
                draggable
                className={`${BUTTON_CLASS} cursor-grab active:cursor-grabbing`}
                aria-label={t("gutter.handle")}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                title={t("gutter.handle")}
                onDragStart={(event) => startBlockDrag(editor.view, pos, event.nativeEvent)}
                onDragEnd={() => endBlockDrag(editor.view)}
                onClick={() => (menuOpen ? setMenuOpen(false) : openMenuAt(pos))}
            >
                <GripVertical aria-hidden="true" />
            </button>
            <DropdownMenu
                open={menuOpen}
                onOpenChange={setMenuOpen}
                onOpenChangeComplete={(open) => {
                    if (!open) setMenu(null);
                }}
            >
                <DropdownMenuContent
                    anchor={handleRef}
                    align="start"
                    finalFocus={() => editor.view.dom}
                    aria-label={t("gutter.menu")}
                >
                    {targets.length > 0 && (
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <RefreshCw aria-hidden="true" />
                                {t("gutter.turnInto")}
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                {targets.map((kind) => {
                                    const Icon = SLASH_ICONS[TARGET_ITEM[kind]];
                                    return (
                                        <DropdownMenuItem key={kind} onClick={() => turnInto(editor, kind, pos)}>
                                            <Icon aria-hidden="true" />
                                            {t(`slash.items.${TARGET_ITEM[kind]}`)}
                                        </DropdownMenuItem>
                                    );
                                })}
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                    )}
                    <DropdownMenuItem
                        disabledReason={block.node.type.name === "tocMarker" ? t("gutter.oneToc") : undefined}
                        onClick={() => run(duplicateBlock(pos))}
                    >
                        <Copy aria-hidden="true" />
                        {t("gutter.duplicate")}
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={block.index === 0} onClick={() => run(moveBlock("up", pos))}>
                        <ArrowUp aria-hidden="true" />
                        {t("gutter.moveUp")}
                        <DropdownMenuShortcut keys="Alt+Shift+ArrowUp" />
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={block.index === last} onClick={() => run(moveBlock("down", pos))}>
                        <ArrowDown aria-hidden="true" />
                        {t("gutter.moveDown")}
                        <DropdownMenuShortcut keys="Alt+Shift+ArrowDown" />
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="danger" onClick={() => run(deleteBlock(pos))}>
                        <Trash2 aria-hidden="true" />
                        {t("gutter.delete")}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}
