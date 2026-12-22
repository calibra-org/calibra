"use client";

import { NodeSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import type { Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { useTranslations } from "next-intl";
import { type ReactNode, type RefObject, useMemo } from "react";

import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import {
    BetweenHorizontalEnd,
    BetweenHorizontalStart,
    BetweenVerticalEnd,
    BetweenVerticalStart,
    Bold,
    Code,
    ImageUp,
    Italic,
    Link2,
    PanelTop,
    Pencil,
    RemoveFormatting,
    Strikethrough,
    Trash2,
    Underline,
} from "#/icons";
import { cn } from "#/lib/utils";

import type { ImageAttrs } from "./image-node";
import type { ImageSize } from "./model";
import type { EditorUiState } from "./state";
import { ToolButton } from "./tool-button";
import { alignFaces, clearFormatting } from "./toolbar";

const MENU_CLASS = cn(
    "z-(--z-popover) flex items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-popover",
    "[&[data-hidden]]:hidden",
);

/** Image placement reads as a side: «راست» / «وسط» / «چپ». */
const SIDE_LABEL = { alignRight: "sideRight", alignCenter: "sideCenter", alignLeft: "sideLeft" } as const;

function Divider() {
    return <span className="mx-0.5 h-4 w-px shrink-0 bg-border" aria-hidden="true" />;
}

interface MenusProps {
    editor: Editor;
    state: EditorUiState;
    dir: "ltr" | "rtl";
    /** The element the page scrolls in (`<main>`, or the fullscreen body), so the menus follow it. */
    scrollTarget: HTMLElement | null;
    onLink: () => void;
    onEditImage: (pos: number) => void;
    onReplaceImage: (pos: number) => void;
    /** The editor's sticky toolbar: menus keep clear of it. */
    toolbar: RefObject<HTMLElement | null>;
    /** One of the editor's dialogs (media picker, image details) is open: the menus hide under it. */
    suspended?: boolean;
}

/**
 * Menus open above what they act on and drop below only when that would run into the editor's
 * sticky toolbar. The space the toolbar takes is measured on every positioning pass (Floating UI's
 * derivable options): the strip from the scroll area's top down to the toolbar's bottom edge counts
 * as "no room", so flip moves the menu below and shift never slides it under the toolbar. When the
 * toolbar is off screen (scrolled past the editor) the full height is free again.
 */
function useMenuOptions(scrollTarget: HTMLElement | null, toolbar: RefObject<HTMLElement | null>) {
    return useMemo(() => {
        const padding = () => {
            const boundaryTop = scrollTarget?.getBoundingClientRect().top ?? 0;
            const bar = toolbar.current?.getBoundingClientRect();
            const covered = bar !== undefined && bar.bottom > boundaryTop ? bar.bottom - boundaryTop : 0;
            return { top: covered + 8, bottom: 8, left: 8, right: 8 };
        };
        return {
            placement: "top" as const,
            offset: 8,
            flip: () => ({ padding: padding() }),
            shift: () => ({ padding: padding() }),
            scrollTarget: scrollTarget ?? undefined,
        };
    }, [scrollTarget, toolbar]);
}

/**
 * The three contextual menus over the text: formatting for a text selection, size / place / alt /
 * replace / remove for a selected image, and rows / columns / header for the table the cursor is
 * in. Each is a tiptap `BubbleMenu` (Floating UI), shown only when its context holds, so at most one
 * is visible: a text selection inside a table shows the formatting menu, a bare cursor the table one.
 */
export function BubbleMenus(props: MenusProps) {
    return (
        <>
            <TextBubble {...props} />
            <ImageBubble {...props} />
            <TableBubble {...props} />
        </>
    );
}

function TextBubble({ editor, state, scrollTarget, onLink, toolbar, suspended }: MenusProps) {
    const t = useTranslations("RichTextEditor");
    const options = useMenuOptions(scrollTarget, toolbar);
    const run = (command: (instance: Editor) => void) => () => command(editor);
    return (
        <BubbleMenu
            editor={editor}
            pluginKey="raaytiTextBubble"
            options={options}
            className={cn(MENU_CLASS, suspended && "!hidden")}
            role="toolbar"
            aria-label={t("textBubble")}
            shouldShow={({ editor: instance, state: editorState }) => {
                const { selection } = editorState;
                if (!instance.isEditable || selection.empty) return false;
                if (selection instanceof NodeSelection || selection instanceof CellSelection) return false;
                return true;
            }}
        >
            <Mark label={t("bold")} keys="Mod+B" active={state.bold} onClick={run((e) => e.chain().focus().toggleBold().run())}>
                <Bold aria-hidden="true" />
            </Mark>
            <Mark
                label={t("italic")}
                keys="Mod+I"
                active={state.italic}
                onClick={run((e) => e.chain().focus().toggleItalic().run())}
            >
                <Italic aria-hidden="true" />
            </Mark>
            <Mark
                label={t("underline")}
                keys="Mod+U"
                active={state.underline}
                onClick={run((e) => e.chain().focus().toggleUnderline().run())}
            >
                <Underline aria-hidden="true" />
            </Mark>
            <Mark
                label={t("strike")}
                keys="Mod+Shift+S"
                active={state.strike}
                onClick={run((e) => e.chain().focus().toggleStrike().run())}
            >
                <Strikethrough aria-hidden="true" />
            </Mark>
            <Mark label={t("code")} keys="Mod+E" active={state.code} onClick={run((e) => e.chain().focus().toggleCode().run())}>
                <Code aria-hidden="true" />
            </Mark>
            <Divider />
            <Mark label={t("link")} keys="Mod+K" active={state.link} onClick={onLink}>
                <Link2 aria-hidden="true" />
            </Mark>
            <Mark label={t("clearFormatting")} keys="Mod+\" onClick={run(clearFormatting)}>
                <RemoveFormatting aria-hidden="true" />
            </Mark>
        </BubbleMenu>
    );
}

/** Bubble buttons keep the editor's selection: the press must not move focus out of the text. */
function Mark(props: { label: string; keys?: string; active?: boolean; onClick: () => void; children: ReactNode }) {
    return <ToolButton {...props} onMouseDown={(event) => event.preventDefault()} />;
}

function selectedImage(editor: Editor): { pos: number; attrs: ImageAttrs } | null {
    const { selection } = editor.state;
    if (!(selection instanceof NodeSelection) || selection.node.type.name !== "image") return null;
    return { pos: selection.from, attrs: selection.node.attrs as ImageAttrs };
}

function ImageBubble({ editor, dir, scrollTarget, onEditImage, onReplaceImage, toolbar, suspended }: MenusProps) {
    const t = useTranslations("RichTextEditor");
    const options = useMenuOptions(scrollTarget, toolbar);
    const faces = alignFaces(dir);
    const image = selectedImage(editor);
    const update = (attrs: Partial<ImageAttrs>) => {
        editor.chain().focus().updateAttributes("image", attrs).run();
    };
    return (
        <BubbleMenu
            editor={editor}
            pluginKey="raaytiImageBubble"
            options={options}
            className={cn(MENU_CLASS, suspended && "!hidden")}
            role="toolbar"
            aria-label={t("imageBubble")}
            shouldShow={({ editor: instance }) => instance.isEditable && selectedImage(instance) !== null}
        >
            {image !== null && (
                <>
                    <SegmentedControl
                        aria-label={t("imageSize")}
                        value={image.attrs.size}
                        onValueChange={(size: ImageSize) => update({ size })}
                    >
                        <SegmentedControlItem value="small">{t("imageSizeSmall")}</SegmentedControlItem>
                        <SegmentedControlItem value="medium">{t("imageSizeMedium")}</SegmentedControlItem>
                        <SegmentedControlItem value="full">{t("imageSizeFull")}</SegmentedControlItem>
                    </SegmentedControl>
                    <Divider />
                    {(["start", "center", "end"] as const).map((align) => {
                        const face = faces[align];
                        return (
                            <ToolButton
                                key={align}
                                label={t(SIDE_LABEL[face.label])}
                                active={image.attrs.align === align}
                                disabledReason={image.attrs.size === "full" ? t("imageFullNoAlign") : undefined}
                                onClick={() => update({ align })}
                            >
                                <face.Icon aria-hidden="true" />
                            </ToolButton>
                        );
                    })}
                    <Divider />
                    <ToolButton label={t("imageEdit")} onClick={() => onEditImage(image.pos)}>
                        <Pencil aria-hidden="true" />
                    </ToolButton>
                    <ToolButton
                        label={t("imageReplace")}
                        disabled={image.attrs.uploadId !== null}
                        onClick={() => onReplaceImage(image.pos)}
                    >
                        <ImageUp aria-hidden="true" />
                    </ToolButton>
                    <ToolButton
                        label={t("imageRemove")}
                        keys="Backspace"
                        className="text-danger hover:bg-danger-subtle hover:text-danger"
                        onClick={() => editor.chain().focus().deleteSelection().run()}
                    >
                        <Trash2 aria-hidden="true" />
                    </ToolButton>
                </>
            )}
        </BubbleMenu>
    );
}

/** The DOM of the table around the selection, for anchoring the table menu to its top edge. */
function tableElement(editor: Editor): HTMLElement | null {
    const { $from } = editor.state.selection;
    for (let depth = $from.depth; depth > 0; depth -= 1) {
        if ($from.node(depth).type.name === "table") {
            const dom = editor.view.nodeDOM($from.before(depth));
            return dom instanceof HTMLElement ? dom : null;
        }
    }
    return null;
}

function TableBubble({ editor, scrollTarget, toolbar, suspended }: MenusProps) {
    const t = useTranslations("RichTextEditor");
    const options = useMenuOptions(scrollTarget, toolbar);
    const run = (command: (instance: Editor) => boolean) => () => {
        command(editor);
    };
    const virtual = useMemo(
        () => () => {
            const element = tableElement(editor);
            if (element === null) return null;
            return {
                getBoundingClientRect: () => element.getBoundingClientRect(),
                getClientRects: () => element.getClientRects(),
            };
        },
        [editor],
    );
    return (
        <BubbleMenu
            editor={editor}
            pluginKey="raaytiTableBubble"
            options={options}
            getReferencedVirtualElement={virtual}
            className={cn(MENU_CLASS, suspended && "!hidden")}
            role="toolbar"
            aria-label={t("tableBubble")}
            shouldShow={({ editor: instance, state: editorState }) => {
                const { selection } = editorState;
                if (!instance.isEditable || !instance.isActive("table")) return false;
                return selection.empty || selection instanceof CellSelection;
            }}
        >
            <Mark label={t("tableRowAbove")} onClick={run((e) => e.chain().focus().addRowBefore().run())}>
                <BetweenHorizontalStart aria-hidden="true" />
            </Mark>
            <Mark label={t("tableRowBelow")} onClick={run((e) => e.chain().focus().addRowAfter().run())}>
                <BetweenHorizontalEnd aria-hidden="true" />
            </Mark>
            <Mark label={t("tableDeleteRow")} onClick={run((e) => e.chain().focus().deleteRow().run())}>
                <span className="relative inline-flex">
                    <BetweenHorizontalStart aria-hidden="true" className="opacity-40" />
                    <Trash2 aria-hidden="true" className="absolute -end-1 -bottom-1 size-2.5! text-danger" />
                </span>
            </Mark>
            <Divider />
            <Mark label={t("tableColumnBefore")} onClick={run((e) => e.chain().focus().addColumnBefore().run())}>
                <BetweenVerticalStart aria-hidden="true" data-rtl-flip="" />
            </Mark>
            <Mark label={t("tableColumnAfter")} onClick={run((e) => e.chain().focus().addColumnAfter().run())}>
                <BetweenVerticalEnd aria-hidden="true" data-rtl-flip="" />
            </Mark>
            <Mark label={t("tableDeleteColumn")} onClick={run((e) => e.chain().focus().deleteColumn().run())}>
                <span className="relative inline-flex">
                    <BetweenVerticalStart aria-hidden="true" className="opacity-40" data-rtl-flip="" />
                    <Trash2 aria-hidden="true" className="absolute -end-1 -bottom-1 size-2.5! text-danger" />
                </span>
            </Mark>
            <Divider />
            <Mark label={t("tableHeaderRow")} onClick={run((e) => e.chain().focus().toggleHeaderRow().run())}>
                <PanelTop aria-hidden="true" />
            </Mark>
            <Mark label={t("tableDelete")} onClick={run((e) => e.chain().focus().deleteTable().run())}>
                <Trash2 aria-hidden="true" className="text-danger" />
            </Mark>
        </BubbleMenu>
    );
}
