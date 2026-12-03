"use client";

import { useTranslations } from "next-intl";
import { type DragEvent, memo, useState } from "react";

import { Check, File, FileArchive, FileAudio, FileSpreadsheet, FileText, FileVideo } from "#/icons";
import { mediaVariantUrl } from "#/lib/media-variants";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { classifyMediaType, type MediaCategory } from "./types";

/** Intrinsic size hint for the `medium` (~300px) rendition; CSS still sizes the tile. */
export const TILE_IMAGE_PX = 300;

interface MediaTileProps {
    row: AdminMedia;
    /** Position in the grid, for arrow-key navigation (`data-tile-index`). */
    index: number;
    selected: boolean;
    isActive: boolean;
    bulkMode: boolean;
    /** Plain-mode click: open the details modal for this row. */
    onOpen: (row: AdminMedia) => void;
    /** Bulk-mode click and the corner checkbox: flip this row's selection. */
    onToggle: (id: number) => void;
    /** Drag start: the grid puts the ids being moved on the drag (a folder in the rail takes them). */
    onDragStart: (row: AdminMedia, event: DragEvent<HTMLElement>) => void;
}

/**
 * One grid tile. The whole tile is a `<button>` so a single click anywhere selects (in bulk mode)
 * or opens the modal (in plain mode). The select affordance in the top-end corner is duplicated
 * for keyboard users via an explicit `<button>` overlay; in bulk mode it stays visible, in plain
 * mode it appears on hover/focus. Memoised behind row-keyed callbacks, so selecting or opening one
 * tile re-renders only the tiles whose `selected` / `isActive` flag flipped.
 */
export const MediaTile = memo(function MediaTile({
    row,
    index,
    selected,
    isActive,
    bulkMode,
    onOpen,
    onToggle,
    onDragStart,
}: MediaTileProps) {
    const tTile = useTranslations("Media.tile");
    const display = row.title ?? row.filename;
    const category = classifyMediaType(row.mime);
    const ariaLabel = bulkMode ? tTile("selectAria", { name: display }) : tTile("openAria", { name: display });
    /**
     * Until the thumbnail has painted, the tile stays a neutral muted square with a quiet caption —
     * the dark legibility gradient only makes sense over an actual image.
     */
    const [loaded, setLoaded] = useState(false);
    const isImage = category === "image";
    return (
        <div
            draggable
            onDragStart={(event) => onDragStart(row, event)}
            className={cn(
                "group relative",
                selected && "rounded-lg ring-2 ring-selected-edge ring-offset-2 ring-offset-background",
            )}
        >
            <button
                type="button"
                data-tile-index={index}
                draggable={false}
                onClick={() => (bulkMode ? onToggle(row.id) : onOpen(row))}
                aria-label={ariaLabel}
                aria-pressed={bulkMode ? selected : undefined}
                className={cn(
                    "flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border text-muted-foreground transition-colors",
                    isImage ? "bg-muted" : "bg-card",
                    isActive && !selected && "border-ring",
                    !isActive && !selected && "border-border hover:border-input",
                )}
            >
                {isImage ? (
                    // oxlint-disable-next-line nextjs/no-img-element -- external thumbnails, no Next/Image loader configured
                    <img
                        ref={(el) => {
                            if (el !== null && el.complete && el.naturalWidth > 0) setLoaded(true);
                        }}
                        src={mediaVariantUrl(row, "medium")}
                        alt={row.alt ?? display}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        width={TILE_IMAGE_PX}
                        height={TILE_IMAGE_PX}
                        onLoad={() => setLoaded(true)}
                        className={cn("size-full object-cover transition-opacity", loaded ? "opacity-100" : "opacity-0")}
                    />
                ) : (
                    <FilePlaceholder category={category} filename={display} />
                )}
            </button>

            <button
                type="button"
                tabIndex={bulkMode ? 0 : -1}
                onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onToggle(row.id);
                }}
                aria-label={tTile("selectAria", { name: display })}
                aria-pressed={selected}
                className={cn(
                    "absolute end-2 top-2 inline-flex size-7 items-center justify-center rounded-full border-2 transition-[colors,opacity]",
                    /**
                     * Visibility rule. Selected tiles always render the filled-primary badge so
                     * the operator can scan a grid and instantly see what's checked, even after
                     * they've moved the cursor away. Bulk mode keeps the empty affordance always
                     * visible so the operator knows the tile is clickable as a checkbox. Plain
                     * mode hides the empty affordance until the tile is hovered or focused.
                     */
                    selected
                        ? "border-primary bg-primary text-primary-foreground opacity-100"
                        : bulkMode
                          ? "border-on-scrim-edge bg-background/70 text-transparent opacity-100 hover:text-foreground"
                          : "border-on-scrim-edge bg-background/70 text-transparent opacity-0 hover:text-foreground group-focus-within:opacity-100 group-hover:opacity-100",
                )}
            >
                <Check className="size-4" aria-hidden="true" />
            </button>

            {row.usageCount === 0 ? (
                /** «استفاده‌نشده»: nothing in the shop uses the file (the list's usage count), so it is safe to clear out. */
                <span className="pointer-events-none absolute start-2 top-2 rounded-full border border-border bg-card px-2 py-0.5 text-micro text-muted-foreground">
                    {tTile("unused")}
                </span>
            ) : null}

            {isImage && (
                <div
                    className={cn(
                        "pointer-events-none absolute inset-x-0 bottom-0 truncate rounded-b-lg px-2 pt-5 pb-1.5 text-start text-meta",
                        /** A light caption that only appears on hover / focus, so the grid reads as images, not labels. */
                        loaded
                            ? "bg-gradient-to-t from-scrim to-transparent text-on-scrim opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
                            : "text-muted-foreground",
                    )}
                >
                    {display}
                </div>
            )}
        </div>
    );
});

interface FilePlaceholderProps {
    category: MediaCategory;
    filename: string;
}

export function FilePlaceholder({ category, filename }: FilePlaceholderProps) {
    const Icon = pickIcon(category);
    return (
        <div className="flex size-full flex-col items-center justify-center gap-2 bg-inset px-2 text-center">
            <Icon className="size-8 text-faint" aria-hidden="true" />
            <bdi className="line-clamp-2 break-all text-meta text-muted-foreground">{filename}</bdi>
        </div>
    );
}

function pickIcon(category: MediaCategory) {
    if (category === "audio") return FileAudio;
    if (category === "video") return FileVideo;
    if (category === "spreadsheet") return FileSpreadsheet;
    if (category === "archive") return FileArchive;
    if (category === "document") return FileText;
    return File;
}
