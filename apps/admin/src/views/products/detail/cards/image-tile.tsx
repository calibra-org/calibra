"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Checkbox } from "#/components/ui/checkbox";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { Progress } from "#/components/ui/progress";
import { SortableHandle, useSortableItem } from "#/components/ui/sortable-list";
import { Spinner } from "#/components/ui/spinner";
import {
    AlertTriangle,
    CheckSquare,
    ChevronEnd,
    ChevronStart,
    ImageIcon,
    ImagePlus,
    Maximize2,
    MoreHorizontal,
    Pencil,
    RefreshCw,
    RotateCcw,
    Star,
    Upload,
    X,
} from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

import type { ImageIssue } from "./images-model";
import type { PendingUpload } from "./use-gallery-uploads";

/** One square cell of the gallery grid; the cover spans 2 × 2. Every tile kind shares it, so nothing shifts. */
export const TILE_FRAME = "relative aspect-square min-w-0 overflow-hidden rounded-md border bg-inset";

/** A pill on top of the photo: opaque enough to read over any image, in both themes. */
const PILL = "inline-flex h-5 items-center gap-1 rounded-full px-1.5 font-medium text-micro shadow-xs";

/** Controls over the photo: hidden at rest, shown on hover / focus / touch, or always while selecting. */
const REVEAL =
    "opacity-0 transition-opacity duration-150 group-hover/tile:opacity-100 group-focus-within/tile:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none";

export interface ImageTileProps {
    id: number;
    index: number;
    total: number;
    url: string | null;
    issues: readonly ImageIssue[];
    versionCount: number;
    /** The versions' names, for the badge's tooltip. */
    versionNames: string;
    selected: boolean;
    selecting: boolean;
    onOpen: () => void;
    onToggleSelect: (range: boolean) => void;
    onMakeCover: () => void;
    onEditAlt: () => void;
    onReplace: () => void;
    onNudge: (delta: -1 | 1) => void;
    onRemove: () => void;
}

/**
 * A gallery tile: the photo (click / Enter / Space opens the viewer; a pointer drag reorders), a
 * checkbox and the ⋯ menu + grip over it, and badges for the cover, a missing alt, a low resolution
 * and the versions that use it. While a tile is dragged its slot stays as a dashed placeholder and
 * the tile under the pointer shows an insertion bar on the side it will land.
 */
export function ImageTile({
    id,
    index,
    total,
    url,
    issues,
    versionCount,
    versionNames,
    selected,
    selecting,
    onOpen,
    onToggleSelect,
    onMakeCover,
    onEditAlt,
    onReplace,
    onNudge,
    onRemove,
}: ImageTileProps) {
    const t = useTranslations("Products.record.images");
    const { setNodeRef, style, isDragging, dropIndicator, handle, dataAttributes } = useSortableItem(id);
    const isCover = index === 0;
    const position = { index: index + 1, total };
    const missingAlt = issues.includes("missingAlt");
    const lowRes = issues.includes("lowRes");

    return (
        <li
            ref={setNodeRef}
            style={style}
            {...dataAttributes}
            className={cn("group/tile relative min-w-0", isCover && "col-span-2 row-span-2")}
        >
            <div
                className={cn(
                    TILE_FRAME,
                    selected ? "border-selected-edge" : isCover ? "border-border-strong" : "border-border-subtle",
                    isDragging && "border-border-strong border-dashed",
                )}
            >
                <button
                    type="button"
                    data-gallery-open={id}
                    onClick={onOpen}
                    onMouseDown={handle.onMouseDown}
                    onTouchStart={handle.onTouchStart}
                    aria-label={isCover ? t("tileCoverLabel", position) : t("tileLabel", position)}
                    aria-describedby="product-gallery-open-hint"
                    className={cn(
                        "absolute inset-0 block size-full cursor-zoom-in outline-none",
                        "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid focus-visible:-outline-offset-2",
                        isDragging && "invisible",
                    )}
                >
                    {url === null ? (
                        <span className="grid size-full place-items-center text-faint">
                            <ImageIcon className="size-5" aria-hidden="true" />
                        </span>
                    ) : (
                        /* oxlint-disable-next-line nextjs/no-img-element -- object-storage variant; next/image has no loader for the media bucket */
                        <img
                            src={url}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            draggable={false}
                            className="size-full object-contain"
                        />
                    )}
                </button>

                {isDragging ? null : (
                    <>
                        <div
                            className={cn(
                                "absolute start-1.5 top-1.5 grid size-6 place-items-center rounded-md bg-background/90 shadow-xs",
                                selecting || selected ? "opacity-100" : cn(REVEAL, "pointer-coarse:hidden"),
                            )}
                        >
                            <Checkbox
                                checked={selected}
                                aria-label={t("select", { index: index + 1 })}
                                onCheckedChange={(_checked, details) => {
                                    const event = details.event as Partial<MouseEvent> | undefined;
                                    onToggleSelect(event?.shiftKey === true);
                                }}
                            />
                        </div>
                        <div className={cn("absolute end-1.5 top-1.5 flex items-center gap-1", REVEAL)}>
                            <SortableHandle
                                {...handle}
                                className="size-6 rounded-md pointer-coarse:hidden bg-background/90 text-muted-foreground shadow-xs hover:bg-background"
                            />
                            <TileMenu
                                index={index}
                                total={total}
                                isCover={isCover}
                                selected={selected}
                                onOpen={onOpen}
                                onToggleSelect={() => onToggleSelect(false)}
                                onMakeCover={onMakeCover}
                                onEditAlt={onEditAlt}
                                onReplace={onReplace}
                                onNudge={onNudge}
                                onRemove={onRemove}
                            />
                        </div>
                        <div className="pointer-events-none absolute start-1.5 bottom-1.5 flex max-w-[calc(100%-0.75rem)] flex-wrap gap-1">
                            {isCover ? (
                                <span className={cn(PILL, "bg-background/90 text-foreground")}>
                                    <Star className="size-3 fill-current" aria-hidden="true" />
                                    {t("cover")}
                                </span>
                            ) : null}
                            {missingAlt ? (
                                <span className={cn(PILL, "bg-warning-subtle text-warning")} title={t("issueHint.missingAlt")}>
                                    <AlertTriangle className="size-3" aria-hidden="true" />
                                    <bdi>{t("badge.missingAlt")}</bdi>
                                </span>
                            ) : null}
                            {lowRes ? (
                                <span className={cn(PILL, "bg-warning-subtle text-warning")}>{t("badge.lowRes")}</span>
                            ) : null}
                            {versionCount > 0 ? (
                                <span
                                    className={cn(PILL, "pointer-events-auto bg-background/90 text-muted-foreground")}
                                    title={versionNames}
                                >
                                    {t("badge.versions", { count: versionCount })}
                                </span>
                            ) : null}
                        </div>
                    </>
                )}
            </div>
            {dropIndicator !== null ? (
                <span
                    aria-hidden="true"
                    className={cn(
                        "pointer-events-none absolute inset-y-1 z-[2] w-[3px] rounded-full bg-drag-indicator",
                        dropIndicator === "before" ? "-start-[5px]" : "-end-[5px]",
                    )}
                />
            ) : null}
        </li>
    );
}

function TileMenu({
    index,
    total,
    isCover,
    selected,
    onOpen,
    onToggleSelect,
    onMakeCover,
    onEditAlt,
    onReplace,
    onNudge,
    onRemove,
}: {
    index: number;
    total: number;
    isCover: boolean;
    selected: boolean;
    onOpen: () => void;
    onToggleSelect: () => void;
    onMakeCover: () => void;
    onEditAlt: () => void;
    onReplace: () => void;
    onNudge: (delta: -1 | 1) => void;
    onRemove: () => void;
}) {
    const t = useTranslations("Products.record.images.menu");
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                aria-label={t("trigger", { index: index + 1 })}
                className={cn(
                    "grid size-6 place-items-center rounded-md bg-background/90 text-muted-foreground shadow-xs outline-none",
                    "hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid data-[popup-open]:text-foreground",
                )}
            >
                <MoreHorizontal className="size-4" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="[--menu-min-width:13rem]">
                <DropdownMenuItem onClick={onOpen}>
                    <Maximize2 aria-hidden="true" />
                    {t("view")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onMakeCover} disabledReason={isCover ? t("alreadyCover") : undefined}>
                    <Star aria-hidden="true" />
                    {t("makeCover")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onEditAlt}>
                    <Pencil aria-hidden="true" />
                    {t("editAlt")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onReplace}>
                    <RefreshCw aria-hidden="true" />
                    {t("replace")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onToggleSelect}>
                    <CheckSquare aria-hidden="true" />
                    {selected ? t("deselect") : t("select")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => onNudge(-1)} disabled={index === 0}>
                    <ChevronStart aria-hidden="true" />
                    {t("moveEarlier")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onNudge(1)} disabled={index === total - 1}>
                    <ChevronEnd aria-hidden="true" />
                    {t("moveLater")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="danger" onClick={onRemove}>
                    <X aria-hidden="true" />
                    {t("remove")}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** The lifted copy that follows the pointer while a tile is dragged. */
export function ImageTileOverlay({ url }: { url: string | null }) {
    return (
        <div className="size-24 -rotate-3 overflow-hidden rounded-md bg-inset ring-2 ring-drag-indicator motion-reduce:rotate-0">
            {url === null ? null : (
                /* oxlint-disable-next-line nextjs/no-img-element -- object-storage variant; next/image has no loader for the media bucket */
                <img src={url} alt="" draggable={false} className="size-full object-contain" />
            )}
        </div>
    );
}

/** An upload in flight: the local preview, its progress, and retry / dismiss once it fails. */
export function PendingTile({
    upload,
    onRetry,
    onDismiss,
}: {
    upload: PendingUpload;
    onRetry: () => void;
    onDismiss: () => void;
}) {
    const t = useTranslations("Products.record.images.pending");
    const locale = useLocale() as Locale;
    const failed = upload.status === "failed";
    return (
        <li className="min-w-0" aria-busy={!failed}>
            <div
                className={cn(TILE_FRAME, failed ? "border-danger" : "border-border-subtle")}
                title={upload.error ?? upload.name}
            >
                {/* oxlint-disable-next-line nextjs/no-img-element -- a local blob preview of the file being uploaded */}
                <img src={upload.preview} alt="" draggable={false} className="size-full object-contain opacity-45" />
                {failed ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-card/90 p-2 text-center">
                        <AlertTriangle className="size-4 text-danger" aria-hidden="true" />
                        <span className="font-medium text-danger text-meta">{t("failed")}</span>
                        <span className="flex gap-1">
                            <button
                                type="button"
                                onClick={onRetry}
                                aria-label={`${t("retry")}: ${upload.name}`}
                                title={t("retry")}
                                className="grid size-7 place-items-center rounded-md text-foreground outline-none hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
                            >
                                <RotateCcw className="size-4" aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                onClick={onDismiss}
                                aria-label={`${t("dismiss")}: ${upload.name}`}
                                title={t("dismiss")}
                                className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
                            >
                                <X className="size-4" aria-hidden="true" />
                            </button>
                        </span>
                    </div>
                ) : (
                    <div className="absolute inset-x-2 bottom-2 flex flex-col gap-1">
                        <span className="flex items-center gap-1.5 text-micro text-foreground">
                            <Spinner size="xs" />
                            <span className="min-w-0 flex-1 truncate">
                                {upload.status === "queued" ? t("queued") : t("uploading")}
                            </span>
                            <span className="tabular-nums">{formatPercent(upload.percent, locale)}</span>
                        </span>
                        <Progress value={upload.percent} aria-label={upload.name} />
                    </div>
                )}
            </div>
        </li>
    );
}

/** The last cell: add more, by upload or from the library. Also a drop target (the whole card is). */
export function AddTile({ onUpload, onLibrary }: { onUpload: () => void; onLibrary: () => void }) {
    const t = useTranslations("Products.record.images");
    const action =
        "flex w-full items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-meta text-muted-foreground outline-none transition-colors duration-150 hover:bg-accent hover:text-foreground hover:duration-0 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid motion-reduce:transition-none";
    return (
        <li className="min-w-0">
            <div className={cn(TILE_FRAME, "flex flex-col items-center justify-center gap-1 border-input border-dashed p-2")}>
                <ImagePlus className="mb-1 size-5 text-faint" aria-hidden="true" />
                <button type="button" onClick={onUpload} className={action}>
                    <Upload className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 text-center leading-tight">{t("upload")}</span>
                </button>
                <button type="button" onClick={onLibrary} className={action}>
                    <ImageIcon className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 text-center leading-tight">{t("fromLibrary")}</span>
                </button>
            </div>
        </li>
    );
}

/** «۴۵٪» in Persian, "45%" in English. */
function formatPercent(value: number, locale: Locale): string {
    return locale === "fa" ? `${formatNumber(value, locale)}٪` : `${value}%`;
}
