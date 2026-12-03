"use client";

import {
    closestCenter,
    DndContext,
    type DragEndEvent,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
} from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useTranslations } from "next-intl";
import { type CSSProperties, useState } from "react";
import { useWatch } from "react-hook-form";

import { MediaPicker } from "#/components/media-picker";
import { RecordCard } from "#/components/record/record-card";
import { Button } from "#/components/ui/button";
import { ImageIcon, ImagePlus, Star, X } from "#/icons";
import { variantUrl } from "#/lib/media-variants";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { useMediaUrlMap } from "../sections/media-url-map";

import { useProductForm } from "./shared";

/**
 * «تصاویر» (`docs/detail-pages.md` §2.2 item 3): the featured image and the gallery as one
 * drag-and-drop grid. The first tile is the cover («تصویر شاخص»); dragging a tile to the front, or
 * «تصویر شاخص شود», makes it the cover. Tiles are 96px with the image contained on an inset well.
 * The form keeps `imageMediaIds` in display order; index 0 is the cover the storefront shows.
 */
export function ImagesCard() {
    const t = useTranslations("Products.record.images");
    const { control, setValue } = useProductForm();
    const { getMedia, setManyMedia } = useMediaUrlMap();
    const [pickerOpen, setPickerOpen] = useState(false);
    const ids = useWatch({ control, name: "imageMediaIds" }).filter((id) => Number.isFinite(id));
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );

    const write = (next: number[]) => setValue("imageMediaIds", next, { shouldDirty: true });
    const onDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;
        if (over === null || active.id === over.id) return;
        const from = ids.indexOf(Number(active.id));
        const to = ids.indexOf(Number(over.id));
        if (from === -1 || to === -1) return;
        write(arrayMove(ids, from, to));
    };
    const onAdd = (selection: AdminMedia | AdminMedia[]) => {
        const picked = Array.isArray(selection) ? selection : [selection];
        setManyMedia(picked.map((media) => ({ id: media.id, ref: { url: media.url, variants: media.variants } })));
        const existing = new Set(ids);
        const additions = picked.filter((media) => !existing.has(media.id)).map((media) => media.id);
        if (additions.length > 0) write([...ids, ...additions]);
    };

    return (
        <RecordCard
            title={t("title")}
            description={ids.length > 1 ? t("description") : undefined}
            action={
                ids.length > 0 ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setPickerOpen(true)}>
                        <ImagePlus aria-hidden="true" />
                        {t("add")}
                    </Button>
                ) : undefined
            }
        >
            {ids.length === 0 ? (
                <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className={cn(
                        "flex min-h-32 w-full flex-col items-center justify-center gap-1.5 rounded-md border border-border border-dashed bg-inset px-4 py-6 text-muted-foreground",
                        "outline-none transition-colors duration-150 hover:bg-accent hover:text-foreground hover:duration-0 focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none",
                    )}
                >
                    <ImagePlus className="size-5" aria-hidden="true" />
                    <span className="font-medium text-ui">{t("add")}</span>
                    <span className="text-meta">{t("emptyHint")}</span>
                </button>
            ) : (
                <DndContext id="product-images" sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                    <SortableContext items={ids} strategy={rectSortingStrategy}>
                        <ul className="flex flex-wrap gap-2">
                            {ids.map((id, index) => (
                                <ImageTile
                                    key={id}
                                    id={id}
                                    index={index}
                                    url={variantUrl(getMedia(id), "thumbnail")}
                                    onRemove={() => write(ids.filter((value) => value !== id))}
                                    onMakeCover={() => write([id, ...ids.filter((value) => value !== id)])}
                                />
                            ))}
                            <li>
                                <button
                                    type="button"
                                    onClick={() => setPickerOpen(true)}
                                    aria-label={t("add")}
                                    className={cn(
                                        "grid size-24 place-items-center rounded-md border border-border border-dashed bg-inset text-muted-foreground",
                                        "outline-none transition-colors duration-150 hover:bg-accent hover:text-foreground hover:duration-0 focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none",
                                    )}
                                >
                                    <ImagePlus className="size-5" aria-hidden="true" />
                                </button>
                            </li>
                        </ul>
                    </SortableContext>
                </DndContext>
            )}
            <MediaPicker open={pickerOpen} mode="multiple" value={ids} onOpenChange={setPickerOpen} onSelect={onAdd} />
        </RecordCard>
    );
}

function ImageTile({
    id,
    index,
    url,
    onRemove,
    onMakeCover,
}: {
    id: number;
    index: number;
    url: string | null;
    onRemove: () => void;
    onMakeCover: () => void;
}) {
    const t = useTranslations("Products.record.images");
    const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id });
    const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition };
    const isCover = index === 0;
    return (
        <li ref={setNodeRef} style={style} className={cn("relative", isDragging && "z-10")}>
            <div
                {...attributes}
                {...listeners}
                aria-label={t("dragHandle", { index: index + 1 })}
                className={cn(
                    "group relative size-24 cursor-grab touch-none overflow-hidden rounded-md border bg-inset outline-none active:cursor-grabbing",
                    "focus-visible:outline-2 focus-visible:outline-ring",
                    isCover ? "border-border-strong" : "border-border-subtle",
                    isDragging && "opacity-60",
                )}
            >
                {url === null ? (
                    <div className="grid h-full w-full place-items-center text-faint">
                        <ImageIcon className="size-4" aria-hidden="true" />
                    </div>
                ) : (
                    // oxlint-disable-next-line nextjs/no-img-element -- media thumbnail, no Next/Image loader configured
                    <img
                        src={url}
                        alt={t("imageAlt", { index: index + 1 })}
                        loading="lazy"
                        draggable={false}
                        className="h-full w-full object-contain p-1.5"
                    />
                )}
                {isCover && (
                    <span className="absolute inset-x-1 bottom-1 truncate rounded-sm bg-background/90 px-1 text-center text-foreground text-micro backdrop-blur">
                        {t("cover")}
                    </span>
                )}
                <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-0.5 p-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                    {isCover ? (
                        <span />
                    ) : (
                        <button
                            type="button"
                            aria-label={t("makeCover")}
                            title={t("makeCover")}
                            onClick={onMakeCover}
                            onPointerDown={(event) => event.stopPropagation()}
                            onKeyDown={(event) => event.stopPropagation()}
                            className="grid size-5 place-items-center rounded-sm bg-background/90 text-muted-foreground backdrop-blur hover:text-foreground"
                        >
                            <Star className="size-3" aria-hidden="true" />
                        </button>
                    )}
                    <button
                        type="button"
                        aria-label={t("remove")}
                        title={t("remove")}
                        onClick={onRemove}
                        onPointerDown={(event) => event.stopPropagation()}
                        onKeyDown={(event) => event.stopPropagation()}
                        className="grid size-5 place-items-center rounded-sm bg-background/90 text-muted-foreground backdrop-blur hover:text-danger"
                    >
                        <X className="size-3" aria-hidden="true" />
                    </button>
                </div>
            </div>
        </li>
    );
}
