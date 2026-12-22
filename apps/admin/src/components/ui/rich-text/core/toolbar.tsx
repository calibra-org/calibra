"use client";

import type { Editor } from "@tiptap/react";
import { useTranslations } from "next-intl";
import {
    type ComponentType,
    type KeyboardEvent,
    memo,
    type ReactNode,
    type RefObject,
    useLayoutEffect,
    useRef,
    useState,
} from "react";

import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuGroupLabel,
    DropdownMenuItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import {
    Bold,
    ClipboardPaste,
    Code,
    ImagePlus,
    ImageUp,
    Italic,
    List,
    ListOrdered,
    Maximize2,
    Minimize2,
    MoreHorizontal,
    Quote,
    Redo2,
    RemoveFormatting,
    SeparatorHorizontal,
    SquarePlus,
    Strikethrough,
    Table,
    TextAlignCenter,
    TextAlignEnd,
    TextAlignStart,
    Underline,
    Undo2,
} from "#/icons";
import { cn } from "#/lib/utils";

import type { LinkCodec } from "./link-codec";
import { LinkControl } from "./link-control";
import type { TextAlign } from "./model";
import type { BlockType, EditorUiState } from "./state";
import { TablePicker } from "./table-picker";
import { ToolButton } from "./tool-button";

/** Toolbar groups, in visual order. */
type GroupId = "history" | "block" | "marks" | "align" | "lists" | "blocks" | "insert" | "clear";

const GROUPS: readonly GroupId[] = ["history", "block", "marks", "align", "lists", "blocks", "insert", "clear"];

/** Width of `n` 28px buttons 2px apart. */
const buttons = (n: number) => n * 28 + (n - 1) * 2;

/** Each group's own width in px (the block select is `w-28`); the insert group gains a button with preset blocks. */
const GROUP_WIDTH: Record<GroupId, number> = {
    history: buttons(2),
    block: 112,
    marks: buttons(5),
    align: buttons(3),
    lists: buttons(2),
    blocks: buttons(2),
    insert: buttons(3),
    clear: buttons(1),
};

/** The divider before every group but the first: 1px, `mx-1`, and the toolbar's 2px gap on both sides. */
const DIVIDER = 1 + 8 + 4;

/** Which group folds into «بیشتر» first as the toolbar narrows; the inserts and marks stay longest. */
const FOLD_ORDER: readonly GroupId[] = ["clear", "align", "blocks", "history", "lists", "block", "marks", "insert"];

/** «بیشتر» + fullscreen at the inline end (with `ps-1` and a gap), and the toolbar's `px-1`. */
const RESERVED = buttons(2) + 4 + 2 + 8;

/** Width of a set of visible groups, dividers included. */
function groupsWidth(visible: ReadonlySet<GroupId>, blocks: boolean): number {
    const shown = GROUPS.filter((id) => visible.has(id));
    const extra = blocks && visible.has("insert") ? 30 : 0;
    return shown.reduce((sum, id) => sum + GROUP_WIDTH[id], extra) + Math.max(0, shown.length - 1) * DIVIDER;
}

/**
 * The groups that fit `width`, folding in {@link FOLD_ORDER}. `blocks`: the preset adds the
 * «بلوک» insert button. Pure, for the measuring effect.
 */
export function visibleGroups(width: number, blocks = false): Set<GroupId> {
    const visible = new Set(GROUPS);
    for (const id of FOLD_ORDER) {
        if (RESERVED + groupsWidth(visible, blocks) <= width) break;
        visible.delete(id);
    }
    return visible;
}

/** Shortcut per block type (StarterKit's paragraph / heading keymaps). */
const BLOCK_KEYS: Record<BlockType, string> = {
    paragraph: "Mod+Alt+0",
    h2: "Mod+Alt+2",
    h3: "Mod+Alt+3",
    h4: "Mod+Alt+4",
};

export function setBlock(editor: Editor, block: BlockType): void {
    const chain = editor.chain().focus();
    if (block === "paragraph") chain.setParagraph().run();
    else chain.setHeading({ level: Number(block.slice(1)) as 2 | 3 | 4 }).run();
}

export function setAlign(editor: Editor, align: TextAlign): void {
    if (align === "start") editor.chain().focus().unsetTextAlign().run();
    else editor.chain().focus().setTextAlign(align).run();
}

export function clearFormatting(editor: Editor): void {
    editor.chain().focus().unsetAllMarks().clearNodes().unsetTextAlign().run();
}

/** Physical side names and shortcuts of the logical alignments, per text direction. */
export function alignFaces(dir: "ltr" | "rtl") {
    const right = { label: "alignRight", keys: "Mod+Shift+R" } as const;
    const left = { label: "alignLeft", keys: "Mod+Shift+L" } as const;
    return {
        start: { ...(dir === "rtl" ? right : left), Icon: dir === "rtl" ? TextAlignEnd : TextAlignStart },
        center: { label: "alignCenter", keys: "Mod+Shift+E", Icon: TextAlignCenter },
        end: { ...(dir === "rtl" ? left : right), Icon: dir === "rtl" ? TextAlignStart : TextAlignEnd },
    } as const;
}

/** A block a preset offers in the toolbar's «بلوک» menu (the post's callout, button, code, …). */
export interface ToolbarBlock {
    id: string;
    label: string;
    Icon: ComponentType<{ "aria-hidden"?: boolean | "true" }>;
    keys?: string;
    run: (editor: Editor) => void;
}

export interface ToolbarProps {
    editor: Editor | null;
    state: EditorUiState;
    dir: "ltr" | "rtl";
    linkOpen: boolean;
    onLinkOpenChange: (next: boolean) => void;
    onPickImage: () => void;
    onUploadImage: () => void;
    onPastePlain: () => void;
    fullscreen: boolean;
    onToggleFullscreen: () => void;
    toolbarRef: RefObject<HTMLDivElement | null>;
    className?: string;
    /** How the link control stores a link (the preset's; default the description's plain href). */
    linkCodec?: LinkCodec;
    /** The preset's own blocks, offered from a «بلوک» menu in the insert group (and «بیشتر»). */
    blocks?: readonly ToolbarBlock[];
    /** The preset's own commands on the whole text (the post's typography fixer), always in «بیشتر». */
    tools?: readonly ToolbarBlock[];
}

/**
 * The editor's formatting toolbar, grouped (history · block type · marks · alignment · lists ·
 * quote and rule · link, image, table · clear) with tooltips and platform-aware shortcuts. Groups
 * that don't fit the width fold into «بیشتر» (measured, in {@link FOLD_ORDER}); «بیشتر» also holds
 * paste-as-plain-text. One tab stop: arrow keys walk the controls (roving focus), Alt+F10 from the
 * text lands here, Escape goes back to the text. Memoized: typing re-renders it only when a pressed
 * state flips.
 */
export const Toolbar = memo(function Toolbar({
    editor,
    state,
    dir,
    linkOpen,
    onLinkOpenChange,
    onPickImage,
    onUploadImage,
    onPastePlain,
    fullscreen,
    onToggleFullscreen,
    toolbarRef,
    className,
    linkCodec,
    blocks = NO_BLOCKS,
    tools = NO_BLOCKS,
}: ToolbarProps) {
    const t = useTranslations("RichTextEditor");
    const [visible, setVisible] = useState<Set<GroupId>>(() => new Set(GROUPS));
    const disabled = !state.ready;
    const format = disabled || !state.canFormat;
    const formatReason = disabled || state.canFormat ? undefined : t("codeBlockOnly");
    const run = (command: (instance: Editor) => void) => () => {
        if (editor !== null) command(editor);
    };
    const faces = alignFaces(dir);
    const hasBlocks = blocks.length > 0;

    /** Fold groups into «بیشتر» as the toolbar's width changes. */
    useLayoutEffect(() => {
        const node = toolbarRef.current;
        if (node === null || typeof ResizeObserver === "undefined") return;
        const measure = () => {
            const next = visibleGroups(node.clientWidth, hasBlocks);
            setVisible((current) => (current.size === next.size && [...next].every((id) => current.has(id)) ? current : next));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, [toolbarRef, hasBlocks]);

    /** Roving tab stop: exactly one control is tabbable; the one last focused (the first at start). */
    const lastFocused = useRef(0);
    useLayoutEffect(() => {
        const items = toolbarItems(toolbarRef.current);
        const index = Math.min(lastFocused.current, items.length - 1);
        items.forEach((item, i) => item.setAttribute("tabindex", i === index ? "0" : "-1"));
    });

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const items = toolbarItems(toolbarRef.current);
        const current = items.indexOf(document.activeElement as HTMLElement);
        if (current === -1) return;
        const rtl = toolbarRef.current !== null && getComputedStyle(toolbarRef.current).direction === "rtl";
        const next = rtl ? "ArrowLeft" : "ArrowRight";
        const previous = rtl ? "ArrowRight" : "ArrowLeft";
        let target = -1;
        if (event.key === next) target = (current + 1) % items.length;
        else if (event.key === previous) target = (current - 1 + items.length) % items.length;
        else if (event.key === "Home") target = 0;
        else if (event.key === "End") target = items.length - 1;
        else if (event.key === "Escape" && editor !== null) {
            event.preventDefault();
            editor.commands.focus();
            return;
        }
        if (target === -1) return;
        event.preventDefault();
        focusItem(items, target, lastFocused);
    };

    const show = (id: GroupId) => visible.has(id);
    const folded = GROUPS.filter((id) => !visible.has(id));
    const firstShown = GROUPS.find((id) => visible.has(id));

    return (
        <div
            ref={toolbarRef}
            role="toolbar"
            aria-label={t("toolbarLabel")}
            aria-orientation="horizontal"
            tabIndex={-1}
            onKeyDown={onKeyDown}
            onFocus={(event) => {
                const index = toolbarItems(toolbarRef.current).indexOf(event.target as HTMLElement);
                if (index !== -1) lastFocused.current = index;
            }}
            className={cn("flex min-h-9 items-center gap-0.5 overflow-hidden px-1 py-1", className)}
        >
            {show("history") && (
                <Group first>
                    <ToolButton
                        label={t("undo")}
                        keys="Mod+Z"
                        disabled={disabled || !state.canUndo}
                        onClick={run((e) => e.chain().focus().undo().run())}
                    >
                        <Undo2 aria-hidden="true" data-rtl-flip="" />
                    </ToolButton>
                    <ToolButton
                        label={t("redo")}
                        keys="Mod+Shift+Z"
                        disabled={disabled || !state.canRedo}
                        onClick={run((e) => e.chain().focus().redo().run())}
                    >
                        <Redo2 aria-hidden="true" data-rtl-flip="" />
                    </ToolButton>
                </Group>
            )}
            {show("block") && (
                <Group first={firstShown === "block"}>
                    <Select
                        value={state.block}
                        disabled={format}
                        onValueChange={(value) => {
                            if (editor !== null && value !== null) setBlock(editor, value as BlockType);
                        }}
                    >
                        <SelectTrigger
                            data-toolbar-item=""
                            aria-label={t("blockType")}
                            className="h-7 w-28 border-transparent bg-transparent px-2 hover:border-transparent hover:bg-accent dark:bg-transparent"
                        >
                            <SelectValue>{(value: BlockType) => t(`block.${value}`)}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {(["paragraph", "h2", "h3", "h4"] as const).map((block) => (
                                <SelectItem key={block} value={block}>
                                    <span className="flex w-full items-center justify-between gap-4">
                                        <span className={BLOCK_PREVIEW[block]}>{t(`block.${block}`)}</span>
                                        <DropdownMenuShortcut keys={BLOCK_KEYS[block]} />
                                    </span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Group>
            )}
            {show("marks") && (
                <Group first={firstShown === "marks"}>
                    <ToolButton
                        label={t("bold")}
                        keys="Mod+B"
                        active={state.bold}
                        disabled={disabled}
                        disabledReason={formatReason}
                        onClick={run((e) => e.chain().focus().toggleBold().run())}
                    >
                        <Bold aria-hidden="true" />
                    </ToolButton>
                    <ToolButton
                        label={t("italic")}
                        keys="Mod+I"
                        active={state.italic}
                        disabled={disabled}
                        disabledReason={formatReason}
                        onClick={run((e) => e.chain().focus().toggleItalic().run())}
                    >
                        <Italic aria-hidden="true" />
                    </ToolButton>
                    <ToolButton
                        label={t("underline")}
                        keys="Mod+U"
                        active={state.underline}
                        disabled={disabled}
                        disabledReason={formatReason}
                        onClick={run((e) => e.chain().focus().toggleUnderline().run())}
                    >
                        <Underline aria-hidden="true" />
                    </ToolButton>
                    <ToolButton
                        label={t("strike")}
                        keys="Mod+Shift+S"
                        active={state.strike}
                        disabled={disabled}
                        disabledReason={formatReason}
                        onClick={run((e) => e.chain().focus().toggleStrike().run())}
                    >
                        <Strikethrough aria-hidden="true" />
                    </ToolButton>
                    <ToolButton
                        label={t("code")}
                        keys="Mod+E"
                        active={state.code}
                        disabled={disabled}
                        disabledReason={formatReason}
                        onClick={run((e) => e.chain().focus().toggleCode().run())}
                    >
                        <Code aria-hidden="true" />
                    </ToolButton>
                </Group>
            )}
            {show("align") && (
                <Group first={firstShown === "align"}>
                    {(["start", "center", "end"] as const).map((align) => {
                        const face = faces[align];
                        return (
                            <ToolButton
                                key={align}
                                label={t(face.label)}
                                keys={face.keys}
                                active={state.align === align}
                                disabled={disabled}
                                disabledReason={formatReason}
                                onClick={run((e) => setAlign(e, align))}
                            >
                                <face.Icon aria-hidden="true" />
                            </ToolButton>
                        );
                    })}
                </Group>
            )}
            {show("lists") && (
                <Group first={firstShown === "lists"}>
                    <ToolButton
                        label={t("bulletList")}
                        keys="Mod+Shift+8"
                        active={state.bulletList}
                        disabled={disabled}
                        disabledReason={formatReason}
                        onClick={run((e) => e.chain().focus().toggleBulletList().run())}
                    >
                        <List aria-hidden="true" />
                    </ToolButton>
                    <ToolButton
                        label={t("orderedList")}
                        keys="Mod+Shift+7"
                        active={state.orderedList}
                        disabled={disabled}
                        disabledReason={formatReason}
                        onClick={run((e) => e.chain().focus().toggleOrderedList().run())}
                    >
                        <ListOrdered aria-hidden="true" />
                    </ToolButton>
                </Group>
            )}
            {show("blocks") && (
                <Group first={firstShown === "blocks"}>
                    <ToolButton
                        label={t("blockquote")}
                        keys="Mod+Shift+B"
                        active={state.blockquote}
                        disabled={disabled}
                        disabledReason={formatReason}
                        onClick={run((e) => e.chain().focus().toggleBlockquote().run())}
                    >
                        <Quote aria-hidden="true" />
                    </ToolButton>
                    <ToolButton
                        label={t("horizontalRule")}
                        disabled={disabled}
                        onClick={run((e) => e.chain().focus().setHorizontalRule().run())}
                    >
                        <SeparatorHorizontal aria-hidden="true" />
                    </ToolButton>
                </Group>
            )}
            {show("insert") && (
                <Group first={firstShown === "insert"}>
                    <LinkControl
                        editor={editor}
                        active={state.link}
                        open={linkOpen}
                        onOpenChange={onLinkOpenChange}
                        disabled={disabled}
                        disabledReason={formatReason}
                        codec={linkCodec}
                    />
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            disabled={disabled}
                            render={(props) => (
                                <ToolButton {...props} label={t("image")}>
                                    <ImagePlus aria-hidden="true" />
                                </ToolButton>
                            )}
                        />
                        <DropdownMenuContent align="start" className="w-56">
                            <DropdownMenuItem onClick={onPickImage}>
                                <ImagePlus aria-hidden="true" />
                                {t("imageFromLibrary")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={onUploadImage}>
                                <ImageUp aria-hidden="true" />
                                {t("imageUpload")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <TablePicker
                        editor={editor}
                        dir={dir}
                        disabled={disabled}
                        disabledReason={state.inTable ? t("noNestedTable") : undefined}
                    />
                    {hasBlocks && (
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                disabled={disabled}
                                render={(props) => (
                                    <ToolButton {...props} label={t("blocksMenu")}>
                                        <SquarePlus aria-hidden="true" />
                                    </ToolButton>
                                )}
                            />
                            <DropdownMenuContent align="start" className="w-56">
                                <BlockItems editor={editor} blocks={blocks} disabled={disabled} />
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                </Group>
            )}
            {show("clear") && (
                <Group first={firstShown === "clear"}>
                    <ToolButton
                        label={t("clearFormatting")}
                        keys="Mod+\"
                        disabled={disabled}
                        disabledReason={formatReason}
                        onClick={run(clearFormatting)}
                    >
                        <RemoveFormatting aria-hidden="true" />
                    </ToolButton>
                </Group>
            )}

            <div className="ms-auto flex shrink-0 items-center gap-0.5 ps-1">
                <OverflowMenu
                    editor={editor}
                    state={state}
                    folded={folded}
                    dir={dir}
                    disabled={disabled}
                    onPickImage={onPickImage}
                    onUploadImage={onUploadImage}
                    onPastePlain={onPastePlain}
                    blocks={blocks}
                    tools={tools}
                />
                <ToolButton
                    label={fullscreen ? t("exitFullscreen") : t("fullscreen")}
                    keys={fullscreen ? "Esc" : undefined}
                    active={fullscreen}
                    disabled={disabled}
                    onClick={onToggleFullscreen}
                >
                    {fullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
                </ToolButton>
            </div>
        </div>
    );
});

const NO_BLOCKS: readonly ToolbarBlock[] = [];

/** The preset's blocks as menu items (the «بلوک» menu, and «بیشتر» when the insert group folds). */
function BlockItems({ editor, blocks, disabled }: { editor: Editor | null; blocks: readonly ToolbarBlock[]; disabled: boolean }) {
    return blocks.map((block) => (
        <DropdownMenuItem
            key={block.id}
            disabled={disabled}
            onClick={() => {
                if (editor !== null) block.run(editor);
            }}
        >
            <block.Icon aria-hidden="true" />
            {block.label}
            {block.keys !== undefined && <DropdownMenuShortcut keys={block.keys} />}
        </DropdownMenuItem>
    ));
}

/** How each block type reads in the select's list. */
const BLOCK_PREVIEW: Record<BlockType, string> = {
    paragraph: "text-ui",
    h2: "font-semibold text-heading",
    h3: "font-semibold text-body",
    h4: "font-semibold text-ui",
};

function toolbarItems(root: HTMLElement | null): HTMLElement[] {
    if (root === null) return [];
    return Array.from(root.querySelectorAll<HTMLElement>("[data-toolbar-item]")).filter(
        /** A button that says why it is off keeps its stop, or a keyboard could never reach the reason. */
        (item) =>
            !item.hasAttribute("disabled") && (item.getAttribute("aria-disabled") !== "true" || item.dataset.slot === "button"),
    );
}

function focusItem(items: HTMLElement[], index: number, lastFocused: { current: number }) {
    items.forEach((item, i) => item.setAttribute("tabindex", i === index ? "0" : "-1"));
    lastFocused.current = index;
    items[index]?.focus();
}

/** Moves focus from the text into the toolbar (Alt+F10), onto its current tab stop. */
export function focusToolbar(root: HTMLElement | null): void {
    const items = toolbarItems(root);
    const current = items.find((item) => item.getAttribute("tabindex") === "0") ?? items[0];
    current?.focus();
}

function Group({ children, first = false }: { children: ReactNode; first?: boolean }) {
    return (
        <>
            {!first && <span className="mx-1 h-4 w-px shrink-0 bg-border" aria-hidden="true" />}
            <div className="flex shrink-0 items-center gap-0.5">{children}</div>
        </>
    );
}

interface OverflowMenuProps {
    editor: Editor | null;
    state: EditorUiState;
    folded: GroupId[];
    dir: "ltr" | "rtl";
    disabled: boolean;
    onPickImage: () => void;
    onUploadImage: () => void;
    onPastePlain: () => void;
    blocks: readonly ToolbarBlock[];
    tools: readonly ToolbarBlock[];
}

/** «بیشتر»: the groups that did not fit, then paste-as-plain-text and the preset's tools (always here). */
function OverflowMenu({
    editor,
    state,
    folded,
    dir,
    disabled,
    onPickImage,
    onUploadImage,
    onPastePlain,
    blocks,
    tools,
}: OverflowMenuProps) {
    const t = useTranslations("RichTextEditor");
    const has = (id: GroupId) => folded.includes(id);
    const format = disabled || !state.canFormat;
    const run = (command: (instance: Editor) => void) => () => {
        if (editor !== null) command(editor);
    };
    const faces = alignFaces(dir);
    const sections: ReactNode[] = [];

    if (!disabled && !state.canFormat && folded.some((id) => id !== "history" && id !== "insert")) {
        sections.push(
            <p key="reason" className="max-w-72 px-2 py-1.5 text-meta text-muted-foreground">
                {t("codeBlockOnly")}
            </p>,
        );
    }
    if (has("history")) {
        sections.push(
            <DropdownMenuGroup key="history">
                <DropdownMenuItem disabled={!state.canUndo} onClick={run((e) => e.chain().focus().undo().run())}>
                    <Undo2 aria-hidden="true" data-rtl-flip="" />
                    {t("undo")}
                    <DropdownMenuShortcut keys="Mod+Z" />
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!state.canRedo} onClick={run((e) => e.chain().focus().redo().run())}>
                    <Redo2 aria-hidden="true" data-rtl-flip="" />
                    {t("redo")}
                    <DropdownMenuShortcut keys="Mod+Shift+Z" />
                </DropdownMenuItem>
            </DropdownMenuGroup>,
        );
    }
    if (has("block")) {
        sections.push(
            <DropdownMenuGroup key="block">
                <DropdownMenuGroupLabel>{t("blockType")}</DropdownMenuGroupLabel>
                <DropdownMenuRadioGroup
                    value={state.block}
                    onValueChange={(value) => {
                        if (editor !== null) setBlock(editor, value as BlockType);
                    }}
                >
                    {(["paragraph", "h2", "h3", "h4"] as const).map((block) => (
                        <DropdownMenuRadioItem key={block} value={block} disabled={format}>
                            {t(`block.${block}`)}
                            <DropdownMenuShortcut keys={BLOCK_KEYS[block]} />
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuGroup>,
        );
    }
    if (has("marks")) {
        const marks = [
            {
                id: "bold",
                keys: "Mod+B",
                Icon: Bold,
                on: state.bold,
                toggle: (e: Editor) => e.chain().focus().toggleBold().run(),
            },
            {
                id: "italic",
                keys: "Mod+I",
                Icon: Italic,
                on: state.italic,
                toggle: (e: Editor) => e.chain().focus().toggleItalic().run(),
            },
            {
                id: "underline",
                keys: "Mod+U",
                Icon: Underline,
                on: state.underline,
                toggle: (e: Editor) => e.chain().focus().toggleUnderline().run(),
            },
            {
                id: "strike",
                keys: "Mod+Shift+S",
                Icon: Strikethrough,
                on: state.strike,
                toggle: (e: Editor) => e.chain().focus().toggleStrike().run(),
            },
            {
                id: "code",
                keys: "Mod+E",
                Icon: Code,
                on: state.code,
                toggle: (e: Editor) => e.chain().focus().toggleCode().run(),
            },
        ] as const;
        sections.push(
            <DropdownMenuGroup key="marks">
                {marks.map((mark) => (
                    <DropdownMenuCheckboxItem
                        key={mark.id}
                        checked={mark.on}
                        disabled={format}
                        onCheckedChange={run(mark.toggle)}
                    >
                        <mark.Icon aria-hidden="true" />
                        {t(mark.id)}
                        <DropdownMenuShortcut keys={mark.keys} />
                    </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuGroup>,
        );
    }
    if (has("align")) {
        sections.push(
            <DropdownMenuGroup key="align">
                <DropdownMenuGroupLabel>{t("alignment")}</DropdownMenuGroupLabel>
                <DropdownMenuRadioGroup
                    value={state.align}
                    onValueChange={(value) => {
                        if (editor !== null) setAlign(editor, value as TextAlign);
                    }}
                >
                    {(["start", "center", "end"] as const).map((align) => {
                        const face = faces[align];
                        return (
                            <DropdownMenuRadioItem key={align} value={align} disabled={format}>
                                <face.Icon aria-hidden="true" />
                                {t(face.label)}
                                <DropdownMenuShortcut keys={face.keys} />
                            </DropdownMenuRadioItem>
                        );
                    })}
                </DropdownMenuRadioGroup>
            </DropdownMenuGroup>,
        );
    }
    if (has("lists") || has("blocks")) {
        sections.push(
            <DropdownMenuGroup key="lists">
                {has("lists") && (
                    <>
                        <DropdownMenuCheckboxItem
                            checked={state.bulletList}
                            disabled={format}
                            onCheckedChange={run((e) => e.chain().focus().toggleBulletList().run())}
                        >
                            <List aria-hidden="true" />
                            {t("bulletList")}
                            <DropdownMenuShortcut keys="Mod+Shift+8" />
                        </DropdownMenuCheckboxItem>
                        <DropdownMenuCheckboxItem
                            checked={state.orderedList}
                            disabled={format}
                            onCheckedChange={run((e) => e.chain().focus().toggleOrderedList().run())}
                        >
                            <ListOrdered aria-hidden="true" />
                            {t("orderedList")}
                            <DropdownMenuShortcut keys="Mod+Shift+7" />
                        </DropdownMenuCheckboxItem>
                    </>
                )}
                {has("blocks") && (
                    <>
                        <DropdownMenuCheckboxItem
                            checked={state.blockquote}
                            disabled={format}
                            onCheckedChange={run((e) => e.chain().focus().toggleBlockquote().run())}
                        >
                            <Quote aria-hidden="true" />
                            {t("blockquote")}
                            <DropdownMenuShortcut keys="Mod+Shift+B" />
                        </DropdownMenuCheckboxItem>
                        <DropdownMenuItem disabled={disabled} onClick={run((e) => e.chain().focus().setHorizontalRule().run())}>
                            <SeparatorHorizontal aria-hidden="true" />
                            {t("horizontalRule")}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuGroup>,
        );
    }
    if (has("insert")) {
        sections.push(
            <DropdownMenuGroup key="insert">
                <DropdownMenuItem disabled={disabled} onClick={onPickImage}>
                    <ImagePlus aria-hidden="true" />
                    {t("imageFromLibrary")}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={disabled} onClick={onUploadImage}>
                    <ImageUp aria-hidden="true" />
                    {t("imageUpload")}
                </DropdownMenuItem>
                <DropdownMenuItem
                    disabled={disabled}
                    disabledReason={state.inTable ? t("noNestedTable") : undefined}
                    onClick={run((e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}
                >
                    <Table aria-hidden="true" />
                    {t("insertTable")}
                </DropdownMenuItem>
                <BlockItems editor={editor} blocks={blocks} disabled={disabled} />
            </DropdownMenuGroup>,
        );
    }
    if (has("clear")) {
        sections.push(
            <DropdownMenuGroup key="clear">
                <DropdownMenuItem disabled={format} onClick={run(clearFormatting)}>
                    <RemoveFormatting aria-hidden="true" />
                    {t("clearFormatting")}
                    <DropdownMenuShortcut keys="Mod+\" />
                </DropdownMenuItem>
            </DropdownMenuGroup>,
        );
    }
    sections.push(
        <DropdownMenuGroup key="paste">
            <DropdownMenuItem disabled={disabled} onClick={onPastePlain}>
                <ClipboardPaste aria-hidden="true" />
                {t("pastePlain")}
                <DropdownMenuShortcut keys="Mod+Shift+V" />
            </DropdownMenuItem>
        </DropdownMenuGroup>,
    );
    if (tools.length > 0) {
        sections.push(
            <DropdownMenuGroup key="tools">
                <BlockItems editor={editor} blocks={tools} disabled={disabled} />
            </DropdownMenuGroup>,
        );
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                disabled={disabled}
                render={(props) => (
                    <ToolButton {...props} label={t("more")}>
                        <MoreHorizontal aria-hidden="true" />
                    </ToolButton>
                )}
            />
            <DropdownMenuContent align="end" className="max-h-[min(32rem,var(--available-height))] w-max overflow-y-auto">
                {sections.flatMap((section, index) =>
                    index === 0 ? [section] : [<DropdownMenuSeparator key={`sep-${index}`} />, section],
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
