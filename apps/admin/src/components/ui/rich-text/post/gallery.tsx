"use client";

import {
    type GalleryColumns,
    type GalleryLayout,
    POST_GALLERY_MIN_ITEMS,
    POST_MAX_GALLERY_ITEMS,
    POST_TEXT_CAPS,
} from "@raayti/composer/post";
import { OverlayTarget } from "@raayti/panel-kit/motion";
import { mergeAttributes, Node, NodeViewWrapper, type ReactNodeViewProps, ReactNodeViewRenderer } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";

import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { useRichTextUi } from "#/components/ui/rich-text/core/context";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { SortableHandle, SortableList, useSortableItem } from "#/components/ui/sortable-list";
import { Textarea } from "#/components/ui/textarea";
import { AlertTriangle, ImageIcon, Images, Pencil, Plus, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

import { usePostBlocksUi } from "./blocks-ui";
import {
    type GalleryAction,
    type GalleryItem,
    type GalleryMediaPick,
    galleryMissingAlt,
    galleryProblem,
    galleryReducer,
    parseGalleryItemsData,
    readGalleryColumns,
    readGalleryItems,
    readGalleryLayout,
    storedGalleryItems,
} from "./gallery-model";

/**
 * A gallery of 2–24 library pictures («گالری»), shown as a grid (2 or 3 columns) or a carousel on
 * the storefront. An atom: its pictures are an attribute (`items`: media id, alt, caption), ordered
 * by drag and drop in the node view, added through the media picker, each with its own alt text
 * and caption. A gallery with fewer than two pictures stays in the editor with a notice but is left
 * out of the saved post until one is added (`stripEditorOnly`). A top-level block.
 */
export const Gallery = Node.create({
    name: "gallery",
    group: "topBlock",
    atom: true,
    selectable: true,
    draggable: true,

    addAttributes() {
        return {
            items: {
                default: [],
                parseHTML: (element: HTMLElement) => parseGalleryItemsData(element.getAttribute("data-items")),
            },
            layout: {
                default: "grid",
                parseHTML: (element: HTMLElement) => readGalleryLayout(element.getAttribute("data-layout")),
            },
            columns: {
                default: 3,
                parseHTML: (element: HTMLElement) => readGalleryColumns(element.getAttribute("data-columns")),
            },
        };
    },

    parseHTML() {
        return [{ tag: "div[data-post-gallery]" }];
    },

    renderHTML({ node, HTMLAttributes }) {
        return [
            "div",
            mergeAttributes(HTMLAttributes, {
                "data-post-gallery": "",
                "data-items": JSON.stringify(storedGalleryItems(readGalleryItems(node.attrs.items))),
                "data-layout": readGalleryLayout(node.attrs.layout),
                "data-columns": String(readGalleryColumns(node.attrs.columns)),
            }),
        ];
    },

    addNodeView() {
        return ReactNodeViewRenderer(GalleryView);
    },
});

/** Inserts a gallery of the picked files (in pick order) at the selection. */
export function insertGallery(editor: Editor, media: readonly GalleryMediaPick[]): boolean {
    const items = galleryReducer([], { type: "add", media });
    if (items.length === 0) return false;
    return editor.chain().focus().insertContent({ type: "gallery", attrs: { items } }).run();
}

/** Adds the picked files to the end of the gallery at `pos` (skipping ones it has, up to the cap). */
export function addGalleryImages(editor: Editor, pos: number, media: readonly GalleryMediaPick[]): boolean {
    const node = editor.state.doc.nodeAt(pos);
    if (node?.type.name !== "gallery") return false;
    const items = readGalleryItems(node.attrs.items);
    const next = galleryReducer(items, { type: "add", media });
    if (next === items) return false;
    return editor
        .chain()
        .focus()
        .command(({ tr }) => {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, items: next });
            return true;
        })
        .run();
}

const PILL = "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-micro";

function GalleryView({ node, updateAttributes, editor, selected, getPos }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor.blocks.gallery");
    const locale = useLocale() as "fa" | "en";
    const ui = useRichTextUi();
    const blocks = usePostBlocksUi();
    const listId = useId();
    const items = readGalleryItems(node.attrs.items);
    const layout = readGalleryLayout(node.attrs.layout);
    const columns = readGalleryColumns(node.attrs.columns);
    const editable = editor.isEditable;
    const [editing, setEditing] = useState<GalleryItem | null>(null);
    const problem = galleryProblem(items);
    const missingAlt = galleryMissingAlt(items);

    const dispatch = (action: GalleryAction) => {
        const next = galleryReducer(items, action);
        if (next !== items) updateAttributes({ items: next });
    };
    const srcOf = (id: number) => ui?.imageSrc?.({ media_id: id }) ?? null;
    const addImages = () => {
        const pos = getPos();
        if (typeof pos === "number") blocks?.addGalleryImages(pos);
    };
    const nameOf = (item: GalleryItem) =>
        item.alt.trim() === "" ? t("item", { index: formatNumber(items.indexOf(item) + 1, locale) }) : item.alt;

    return (
        <NodeViewWrapper
            className={cn(
                "my-3 flex flex-col gap-3 rounded-md border border-border bg-inset p-3",
                selected && "outline-2 outline-selected-edge outline-offset-2",
            )}
        >
            <div contentEditable={false} className="flex flex-wrap items-center gap-2">
                <span data-drag-handle="" className="flex min-w-0 flex-1 items-center gap-2 font-medium text-ui">
                    <Images aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    {t("label")}
                    <span className="text-meta text-muted-foreground tabular-nums">
                        {t("count", {
                            count: items.length,
                            formatted: formatNumber(items.length, locale),
                            max: formatNumber(POST_MAX_GALLERY_ITEMS, locale),
                        })}
                    </span>
                </span>
                <SegmentedControl
                    aria-label={t("layout")}
                    value={layout}
                    disabled={!editable}
                    onValueChange={(next: GalleryLayout) => updateAttributes({ layout: next })}
                >
                    <SegmentedControlItem value="grid">{t("grid")}</SegmentedControlItem>
                    <SegmentedControlItem value="carousel">{t("carousel")}</SegmentedControlItem>
                </SegmentedControl>
                {layout === "grid" && (
                    <SegmentedControl
                        aria-label={t("columns")}
                        value={String(columns)}
                        disabled={!editable}
                        onValueChange={(next: string) => updateAttributes({ columns: Number(next) as GalleryColumns })}
                    >
                        <SegmentedControlItem value="2">
                            {t("columnsCount", { count: formatNumber(2, locale) })}
                        </SegmentedControlItem>
                        <SegmentedControlItem value="3">
                            {t("columnsCount", { count: formatNumber(3, locale) })}
                        </SegmentedControlItem>
                    </SegmentedControl>
                )}
                {editable && items.length < POST_MAX_GALLERY_ITEMS && (
                    <Button type="button" size="sm" onClick={addImages}>
                        <Plus aria-hidden="true" />
                        {t("add")}
                    </Button>
                )}
            </div>
            <div contentEditable={false}>
                <SortableList
                    id={`post-gallery-${listId}`}
                    layout="grid"
                    items={items}
                    disabled={!editable}
                    getId={(item) => item.media_id}
                    getLabel={nameOf}
                    onReorder={(ids) => dispatch({ type: "reorder", ids: ids.map(Number) })}
                    renderOverlay={(item) => <TileImage src={srcOf(item.media_id)} className="size-24 rounded-md bg-card" />}
                >
                    <ul
                        aria-label={t("label")}
                        className={cn("grid gap-2", layout === "grid" && columns === 2 ? "grid-cols-2" : "grid-cols-3")}
                    >
                        {items.map((item) => (
                            <GalleryTile
                                key={item.media_id}
                                item={item}
                                name={nameOf(item)}
                                src={srcOf(item.media_id)}
                                editable={editable}
                                onEdit={() => setEditing(item)}
                                onRemove={() => dispatch({ type: "remove", mediaId: item.media_id })}
                            />
                        ))}
                    </ul>
                </SortableList>
            </div>
            {(problem !== null || missingAlt > 0) && (
                <div contentEditable={false} className="flex flex-col gap-1 text-meta">
                    {problem === "tooFew" && (
                        <p className="flex items-center gap-1.5 text-warning">
                            <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
                            {t("tooFew", { min: formatNumber(POST_GALLERY_MIN_ITEMS, locale) })}
                        </p>
                    )}
                    {missingAlt > 0 && (
                        <p className="flex items-center gap-1.5 text-muted-foreground">
                            <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0 text-warning" />
                            {t("missingAlt", { count: missingAlt, formatted: formatNumber(missingAlt, locale) })}
                        </p>
                    )}
                </div>
            )}
            <OverlayTarget target={editing} identity={(item) => item.media_id}>
                {(item, { open }) => (
                    <GalleryItemDialog
                        open={open}
                        item={item}
                        src={srcOf(item.media_id)}
                        onClose={() => setEditing(null)}
                        onSubmit={(patch) => {
                            setEditing(null);
                            dispatch({ type: "update", mediaId: item.media_id, patch });
                        }}
                    />
                )}
            </OverlayTarget>
        </NodeViewWrapper>
    );
}

function TileImage({ src, className }: { src: string | null; className?: string }) {
    return (
        <span className={cn("grid place-items-center overflow-hidden", className)}>
            {src === null ? (
                <ImageIcon aria-hidden="true" className="size-5 text-faint" />
            ) : (
                // oxlint-disable-next-line nextjs/no-img-element -- media-bucket image inside a ProseMirror node view; next/image cannot render here
                <img src={src} alt="" draggable={false} loading="lazy" decoding="async" className="size-full object-cover" />
            )}
        </span>
    );
}

interface GalleryTileProps {
    item: GalleryItem;
    name: string;
    src: string | null;
    editable: boolean;
    onEdit: () => void;
    onRemove: () => void;
}

/** One picture: drag handle, alt / caption, remove, and a chip while it has no alt text. */
function GalleryTile({ item, name, src, editable, onEdit, onRemove }: GalleryTileProps) {
    const t = useTranslations("RichTextEditor.blocks.gallery");
    const { setNodeRef, style, isDragging, dropIndicator, handle, dataAttributes } = useSortableItem(item.media_id);
    return (
        <li ref={setNodeRef} style={style} {...dataAttributes} className="group/tile relative min-w-0">
            <div
                className={cn(
                    "relative aspect-square overflow-hidden rounded-md border border-border-subtle bg-card",
                    isDragging && "border-border-strong border-dashed",
                )}
            >
                <TileImage src={src} className={cn("size-full", isDragging && "invisible")} />
                {!isDragging && (
                    <>
                        {editable && (
                            <div className="absolute end-1.5 top-1.5 flex items-center gap-1">
                                <SortableHandle
                                    {...handle}
                                    className="size-6 rounded-md bg-background/90 text-muted-foreground shadow-xs hover:bg-background"
                                />
                                <IconButton
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    aria-label={t("edit", { name })}
                                    onClick={onEdit}
                                    className="bg-background/90 shadow-xs"
                                >
                                    <Pencil aria-hidden="true" />
                                </IconButton>
                                <IconButton
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    aria-label={t("remove", { name })}
                                    onClick={onRemove}
                                    className="bg-background/90 shadow-xs"
                                >
                                    <X aria-hidden="true" />
                                </IconButton>
                            </div>
                        )}
                        {item.alt.trim() === "" && (
                            <button
                                type="button"
                                onClick={onEdit}
                                disabled={!editable}
                                className={cn(PILL, "absolute start-1.5 bottom-1.5 bg-warning-subtle text-warning")}
                            >
                                <AlertTriangle className="size-3" aria-hidden="true" />
                                {t("noAlt")}
                            </button>
                        )}
                    </>
                )}
            </div>
            {item.caption.trim() !== "" && <p className="mt-1 truncate text-meta text-muted-foreground">{item.caption}</p>}
            {dropIndicator !== null && (
                <span
                    aria-hidden="true"
                    className={cn(
                        "absolute inset-y-0 w-0.5 rounded-full bg-drag-indicator",
                        dropIndicator === "before" ? "-start-1.5" : "-end-1.5",
                    )}
                />
            )}
        </li>
    );
}

interface GalleryItemDialogProps {
    open: boolean;
    item: GalleryItem;
    src: string | null;
    onClose: () => void;
    onSubmit: (patch: { alt: string; caption: string }) => void;
}

/** Alt text and caption of one gallery picture (alt may stay empty in a draft; the chip keeps showing). */
function GalleryItemDialog({ open, item, src, onClose, onSubmit }: GalleryItemDialogProps) {
    const t = useTranslations("RichTextEditor");
    const altId = useId();
    const altHelpId = useId();
    const captionId = useId();
    const formId = useId();
    const [alt, setAlt] = useState(item.alt);
    const [caption, setCaption] = useState(item.caption);

    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        event.stopPropagation();
        onSubmit({ alt: alt.trim(), caption: caption.trim() });
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
            title={t("blocks.gallery.itemTitle")}
            size="lg"
            footer={
                <>
                    <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                        {t("cancel")}
                    </Button>
                    <Button type="submit" form={formId} variant="primary" size="sm">
                        {t("imageSave")}
                    </Button>
                </>
            }
        >
            <form id={formId} onSubmit={submit} className="grid gap-5 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
                <TileImage src={src} className="max-h-48 self-start rounded-md bg-inset" />
                <div className="flex min-w-0 flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={altId} className="font-medium text-foreground text-ui">
                            {t("imageAlt")}
                        </label>
                        <Input
                            id={altId}
                            dir="auto"
                            autoComplete="off"
                            value={alt}
                            maxLength={POST_TEXT_CAPS.alt}
                            aria-describedby={altHelpId}
                            onChange={(event) => setAlt(event.target.value)}
                        />
                        <p id={altHelpId} className="text-meta text-muted-foreground">
                            {t("imageAltHelp")}
                        </p>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={captionId} className="font-medium text-foreground text-ui">
                            {t("imageCaption")}
                        </label>
                        <Textarea
                            id={captionId}
                            dir="auto"
                            rows={2}
                            value={caption}
                            maxLength={POST_TEXT_CAPS.caption}
                            onChange={(event) => setCaption(event.target.value)}
                        />
                    </div>
                </div>
            </form>
        </Dialog>
    );
}
