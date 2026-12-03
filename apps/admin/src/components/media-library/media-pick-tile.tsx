"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { memo, useState } from "react";

import { MENU_CHECKBOX_CHECKED_CLASS, MENU_CHECKBOX_CLASS } from "#/components/ui/menu-item";
import { Check, Eye } from "#/icons";
import { formatNumber } from "#/lib/format";
import { mediaVariantUrl } from "#/lib/media-variants";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { FilePlaceholder, TILE_IMAGE_PX } from "./media-tile";
import { classifyMediaType } from "./types";

/** How the grid shows a picker: one choice or many, and what a tile's eye button and double click do. */
export interface MediaGridPick {
    mode: "single" | "multiple";
    /** Each selected id's 1-based place in the selection (multi mode numbers the tiles with it). */
    order: ReadonlyMap<number, number>;
    /** Pick this file at once: double click, or Enter in single mode. */
    onPick?: (row: AdminMedia) => void;
    /** Preview this file: the eye button, or Space on a focused tile. */
    onPreview: (row: AdminMedia) => void;
    /** Ctrl / ⌘ A in the grid (multi mode): select every loaded tile. */
    onSelectAll?: () => void;
}

interface MediaPickTileProps {
    row: AdminMedia;
    /** Position in the grid, for arrow-key navigation (`data-tile-index`). */
    index: number;
    selected: boolean;
    mode: MediaGridPick["mode"];
    /** 1-based place in the selection, `null` when not selected. */
    order: number | null;
    onToggle: (id: number) => void;
    onPick?: (row: AdminMedia) => void;
    onPreview: (row: AdminMedia) => void;
}

/**
 * The library's tile in a picker («انتخاب رسانه‌ها»): the same thumbnail, caption and selected ring
 * as `/media`, but the whole tile toggles the choice (there is no sheet to open and nothing to drag),
 * and the corner speaks the menu primitives' language instead of a circle: a box at rest that fills
 * and shows the selection order in multi mode, a check on the chosen file only in single mode. The
 * eye button (Space on a focused tile) previews the file; a double click picks it at once.
 */
export const MediaPickTile = memo(function MediaPickTile({
    row,
    index,
    selected,
    mode,
    order,
    onToggle,
    onPick,
    onPreview,
}: MediaPickTileProps) {
    const tTile = useTranslations("Media.tile");
    const tPicker = useTranslations("MediaPicker");
    const locale = useLocale() as Locale;
    const display = row.title ?? row.filename;
    const category = classifyMediaType(row.mime);
    const isImage = category === "image";
    const multiple = mode === "multiple";
    /** Until the thumbnail has painted the tile stays a neutral square (same rule as the library's tile). */
    const [loaded, setLoaded] = useState(false);
    const previewLabel = tPicker("preview", { name: display });
    return (
        <div
            data-picked={selected ? "" : undefined}
            className={cn("group relative", selected && "rounded-lg ring-2 ring-ring ring-offset-2 ring-offset-background")}
        >
            <button
                type="button"
                data-tile-index={index}
                data-media-id={row.id}
                onClick={() => onToggle(row.id)}
                onDoubleClick={onPick === undefined ? undefined : () => onPick(row)}
                aria-label={tTile("selectAria", { name: display })}
                aria-pressed={selected}
                className={cn(
                    "flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border text-muted-foreground transition-colors",
                    isImage ? "bg-muted" : "bg-card",
                    !selected && "border-border hover:border-input",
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

            {/** The choice, decorative: the tile button carries `aria-pressed`. */}
            {multiple ? (
                <span
                    aria-hidden="true"
                    data-slot="pick-mark"
                    className={cn(
                        MENU_CHECKBOX_CLASS,
                        "pointer-events-none absolute end-2 top-2 size-5 font-semibold text-micro tabular-nums shadow-xs",
                        selected && MENU_CHECKBOX_CHECKED_CLASS,
                    )}
                >
                    {order === null ? null : formatNumber(order, locale)}
                </span>
            ) : selected ? (
                <span
                    aria-hidden="true"
                    data-slot="pick-mark"
                    className="pointer-events-none absolute end-2 top-2 grid size-5 place-items-center rounded-sm bg-primary text-primary-foreground shadow-xs"
                >
                    <Check className="size-3.5" aria-hidden="true" />
                </span>
            ) : null}

            <button
                type="button"
                tabIndex={-1}
                onClick={() => onPreview(row)}
                aria-label={previewLabel}
                title={previewLabel}
                className={cn(
                    "absolute start-2 top-2 inline-flex size-7 items-center justify-center rounded-md bg-background/85 text-foreground shadow-xs outline-none",
                    "opacity-0 transition-opacity duration-150 hover:bg-background group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none pointer-coarse:opacity-100",
                )}
            >
                <Eye className="size-4" aria-hidden="true" />
            </button>

            {isImage && (
                <div
                    className={cn(
                        "pointer-events-none absolute inset-x-0 bottom-0 truncate rounded-b-lg px-2 pt-5 pb-1.5 text-start text-meta",
                        loaded
                            ? "bg-gradient-to-t from-black/45 to-transparent text-white opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
                            : "text-muted-foreground",
                    )}
                >
                    {display}
                </div>
            )}
        </div>
    );
});
