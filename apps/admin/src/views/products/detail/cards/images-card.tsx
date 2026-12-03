"use client";

import { OverlayTarget } from "@raayti/panel-kit/motion";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWatch } from "react-hook-form";

import { EmptyState } from "#/components/empty-state";
import { useMediaByIds } from "#/components/media-library/queries";
import { MediaPicker } from "#/components/media-picker";
import { MediaViewer, type ViewerItem } from "#/components/media-viewer/media-viewer";
import { RecordCard } from "#/components/record/record-card";
import { Button } from "#/components/ui/button";
import { SortableList } from "#/components/ui/sortable-list";
import { toast } from "#/components/ui/toast";
import { AlertTriangle, ArrowUpToLine, ImageIcon, Info, Upload, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { variantUrl } from "#/lib/media-variants";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { useMediaUrlMap } from "../sections/media-url-map";

import { AddTile, ImageTile, ImageTileOverlay, PendingTile } from "./image-tile";
import { ImageViewerAside } from "./image-viewer-aside";
import {
    addImages,
    type ImageIssue,
    imageIssues,
    makeCover,
    moveToFront,
    nudgeImage,
    removeImages,
    replaceImage,
    restoreImages,
    summarizeGallery,
    toggleSelection,
    versionsByImage,
} from "./images-model";
import { useProductForm } from "./shared";
import { splitImageFiles, useGalleryUploads } from "./use-gallery-uploads";
import { useVersionNames } from "./versions-card";

/** Inputs, editors and menus keep their own paste. */
const PASTE_IGNORE = 'input, textarea, select, [contenteditable="true"], [role="dialog"]';
const ISSUE_ORDER: readonly ImageIssue[] = ["missingAlt", "lowRes", "notSquare"];

interface ViewerTarget {
    id: number;
    focusAlt: boolean;
}

/**
 * «تصاویر» (`docs/detail-pages.md` §2.2 item 3): the product's gallery. The form keeps
 * `imageMediaIds` in display order (index 0 is the cover the storefront shows) and the header Save
 * sends it as `image_media_ids`, exactly as before; nothing here writes the product on its own.
 *
 * - **Layout.** The cover is a 2 × 2 tile at the start of an even grid of square tiles, then the
 *   uploads in flight, then the add tile. A summary row above counts the images and flags the soft
 *   checks (missing alt, low resolution, not square), each a button to the first offender.
 * - **Viewer.** Click / Enter / Space on a tile opens `MediaViewer` (zoom, pan, filmstrip) with the
 *   photo's facts, its alt text (saved to the library item) and the actions.
 * - **Order.** Drag tiles (an insertion bar shows where it lands), or use the grip from the
 *   keyboard, or the ⋯ menu's «انتقال به قبل / بعد» and «تنظیم به‌عنوان تصویر شاخص».
 * - **Adding.** «بارگذاری» / «از کتابخانه», files dropped anywhere on the card, or pasted. Uploads go
 *   through the library (`POST media`, object storage) and land as tiles in place.
 * - **Removing** only takes the image off the product (the library keeps it), so there is no
 *   confirm: a toast offers «بازگردانی».
 */
/** The gallery's picker opens on the library's «محصولات» group (only images are offered). */
const PRODUCT_IMAGES_SCOPE = { kind: "group", group: "products" } as const;

export function ImagesCard() {
    const t = useTranslations("Products.record.images");
    const locale = useLocale() as Locale;
    const { control, setValue, getValues } = useProductForm();
    const { getMedia, setManyMedia } = useMediaUrlMap();
    const rawIds = useWatch({ control, name: "imageMediaIds" });
    const ids = useMemo(() => rawIds.filter((id) => Number.isFinite(id)), [rawIds]);
    const productName = useWatch({ control, name: "name" }) ?? "";
    const versions = useWatch({ control, name: "versions" });
    const versionNames = useVersionNames(versions);
    const usage = useMemo(() => versionsByImage(versions), [versions]);
    const library = useMediaByIds(ids);
    const factsOf = useCallback((id: number) => library.data?.get(id), [library.data]);
    const summary = summarizeGallery(ids, factsOf);

    const [pickerOpen, setPickerOpen] = useState(false);
    const [replacing, setReplacing] = useState<{ id: number } | null>(null);
    const [viewer, setViewer] = useState<ViewerTarget | null>(null);
    const [rawSelected, setSelected] = useState<Set<number>>(() => new Set());
    /** Only images still in the gallery count as selected (one removed or replaced drops out). */
    const selected = useMemo(() => new Set([...rawSelected].filter((id) => ids.includes(id))), [rawSelected, ids]);
    const [anchor, setAnchor] = useState<number | null>(null);
    const [dragOver, setDragOver] = useState(false);
    const dragDepth = useRef(0);
    const fileInput = useRef<HTMLInputElement>(null);

    const write = useCallback((next: number[]) => setValue("imageMediaIds", next, { shouldDirty: true }), [setValue]);
    const current = useCallback(() => getValues("imageMediaIds").filter((id) => Number.isFinite(id)), [getValues]);

    const remember = useCallback(
        (rows: readonly AdminMedia[]) =>
            setManyMedia(rows.map((media) => ({ id: media.id, ref: { url: media.url, variants: media.variants } }))),
        [setManyMedia],
    );

    /**
     * A just-uploaded image keeps its local preview as its thumbnail, so the tile never flashes
     * blank while the stored rendition downloads. Released when the card unmounts.
     */
    const [localPreviews, setLocalPreviews] = useState<ReadonlyMap<number, string>>(() => new Map());
    const previewsRef = useRef(localPreviews);
    useEffect(() => {
        previewsRef.current = localPreviews;
    }, [localPreviews]);
    useEffect(
        () => () => {
            for (const url of previewsRef.current.values()) URL.revokeObjectURL(url);
        },
        [],
    );

    const uploads = useGalleryUploads(
        useCallback(
            (media: AdminMedia, preview: string) => {
                remember([media]);
                setLocalPreviews((previous) => new Map(previous).set(media.id, preview));
                write(addImages(current(), [media.id]));
            },
            [remember, write, current],
        ),
    );

    const addFiles = useCallback(
        (list: FileList | readonly File[] | null | undefined) => {
            const { images, rejected } = splitImageFiles(Array.from(list ?? []));
            if (rejected > 0) toast.add({ title: t("toast.notImage"), timeout: 4000, data: { tone: "warning" } });
            uploads.add(images);
            return images.length;
        },
        [uploads, t],
    );

    /** Paste: image files on the clipboard upload, unless the caret is in a field or an editor. */
    useEffect(() => {
        const onPaste = (event: ClipboardEvent) => {
            const target = event.target;
            if (target instanceof HTMLElement && target.closest(PASTE_IGNORE) !== null) return;
            const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith("image/"));
            if (files.length === 0) return;
            event.preventDefault();
            uploads.add(files);
            toast.add({ title: t("toast.pasted", { count: files.length }), timeout: 2500, data: { tone: "info" } });
        };
        document.addEventListener("paste", onPaste);
        return () => document.removeEventListener("paste", onPaste);
    }, [uploads, t]);

    const removeWithUndo = useCallback(
        (drop: ReadonlySet<number>) => {
            const snapshot = current();
            const next = removeImages(snapshot, drop);
            if (next.length === snapshot.length) return;
            write(next);
            toast.add({
                title: t("toast.removed", { count: snapshot.length - next.length }),
                description: t("toast.removedHint"),
                timeout: 6000,
                data: {
                    tone: "info",
                    action: { label: t("toast.undo"), onAction: () => write(restoreImages(current(), snapshot)) },
                },
            });
        },
        [current, write, t],
    );

    const cover = useCallback(
        (id: number) => {
            write(makeCover(current(), id));
            toast.add({ title: t("toast.cover"), timeout: 2000, data: { tone: "success" } });
        },
        [current, write, t],
    );

    const onPicked = (selection: AdminMedia | AdminMedia[]) => {
        const picked = Array.isArray(selection) ? selection : [selection];
        remember(picked);
        write(
            addImages(
                current(),
                picked.map((media) => media.id),
            ),
        );
    };

    const onReplaced = (previous: number, selection: AdminMedia | AdminMedia[]) => {
        const media = Array.isArray(selection) ? selection[0] : selection;
        if (media === undefined) return;
        remember([media]);
        write(replaceImage(current(), previous, media.id));
        setViewer((target) => (target !== null && target.id === previous ? { ...target, id: media.id } : target));
    };

    const onDragEnter = (event: DragEvent<HTMLDivElement>) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current += 1;
        setDragOver(true);
    };
    const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragOver(false);
    };
    const onDrop = (event: DragEvent<HTMLDivElement>) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current = 0;
        setDragOver(false);
        addFiles(event.dataTransfer.files);
    };

    const thumbOf = (id: number) => {
        const local = localPreviews.get(id);
        if (local !== undefined) return local;
        const ref = getMedia(id);
        return ref === null ? null : variantUrl(ref, "medium");
    };
    const namesOf = (id: number) => (usage.get(id) ?? []).map((version) => versionNames.nameOf(version));
    const empty = ids.length === 0 && uploads.items.length === 0;
    const selecting = selected.size > 0;
    const openPicker = () => setPickerOpen(true);
    const openFiles = () => fileInput.current?.click();

    const viewerItems: ViewerItem[] = ids.map((id, index) => {
        const ref = getMedia(id);
        const row = library.data?.get(id);
        return {
            id,
            src: row?.url ?? ref?.url ?? "",
            preview: ref === null ? null : variantUrl(ref, "large"),
            thumb: ref === null ? null : variantUrl(ref, "thumbnail"),
            alt: row?.alt ?? null,
            label: row === undefined ? t("tileLabel", { index: index + 1, total: ids.length }) : row.title || row.filename,
            width: row?.width ?? null,
            height: row?.height ?? null,
        };
    });

    return (
        <div
            className="relative"
            onDragEnter={onDragEnter}
            onDragOver={(event) => {
                if (event.dataTransfer.types.includes("Files")) event.preventDefault();
            }}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
        >
            <RecordCard
                title={
                    <span className="flex items-center gap-2">
                        {t("title")}
                        {ids.length > 0 ? (
                            <span className="inline-flex h-4.5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 font-semibold text-micro text-muted-foreground tabular-nums">
                                {formatNumber(ids.length, locale)}
                            </span>
                        ) : null}
                    </span>
                }
                description={t("description")}
                action={
                    empty ? undefined : (
                        <>
                            <Button type="button" variant="ghost" size="sm" onClick={openFiles}>
                                <Upload aria-hidden="true" />
                                {t("upload")}
                            </Button>
                            <Button type="button" variant="ghost" size="sm" onClick={openPicker}>
                                <ImageIcon aria-hidden="true" />
                                {t("fromLibrary")}
                            </Button>
                        </>
                    )
                }
            >
                {empty ? (
                    <EmptyState
                        size="card"
                        dropZone
                        illustration="media"
                        title={t("empty.title")}
                        description={
                            <>
                                {t("empty.description")}
                                <span className="mt-1 block text-faint">{t("empty.tips")}</span>
                            </>
                        }
                        action={{ label: t("uploadFromDevice"), onClick: openFiles }}
                        secondaryAction={{ label: t("chooseFromLibrary"), onClick: openPicker }}
                    />
                ) : (
                    <div className="flex flex-col gap-3">
                        {selecting ? (
                            <SelectionBar
                                count={selected.size}
                                onMoveToFront={() => write(moveToFront(current(), selected))}
                                onRemove={() => removeWithUndo(selected)}
                                onClear={() => setSelected(new Set())}
                            />
                        ) : (
                            <SummaryBar
                                count={ids.length}
                                issues={summary.issues}
                                loading={library.isPending && ids.length > 0}
                                onOpen={(id) => setViewer({ id, focusAlt: false })}
                            />
                        )}
                        <SortableList
                            id="product-images"
                            layout="grid"
                            items={ids}
                            getId={(id) => id}
                            getLabel={(id) => t("tileLabel", { index: ids.indexOf(id) + 1, total: ids.length })}
                            onReorder={(next) => write(next.map(Number))}
                            renderOverlay={(id) => <ImageTileOverlay url={thumbOf(id)} />}
                        >
                            <p id="product-gallery-open-hint" className="sr-only">
                                {t("tileOpenHint")}
                            </p>
                            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]">
                                {ids.map((id, index) => {
                                    const names = namesOf(id);
                                    return (
                                        <ImageTile
                                            key={id}
                                            id={id}
                                            index={index}
                                            total={ids.length}
                                            url={thumbOf(id)}
                                            issues={imageIssues(factsOf(id))}
                                            versionCount={names.length}
                                            versionNames={names.join("، ")}
                                            selected={selected.has(id)}
                                            selecting={selecting}
                                            onOpen={() => setViewer({ id, focusAlt: false })}
                                            onToggleSelect={(range) => {
                                                setSelected((previous) => toggleSelection(ids, previous, id, anchor, range));
                                                setAnchor(id);
                                            }}
                                            onMakeCover={() => cover(id)}
                                            onEditAlt={() => setViewer({ id, focusAlt: true })}
                                            onReplace={() => setReplacing({ id })}
                                            onNudge={(delta) => write(nudgeImage(current(), id, delta))}
                                            onRemove={() => removeWithUndo(new Set([id]))}
                                        />
                                    );
                                })}
                                {uploads.items.map((upload) => (
                                    <PendingTile
                                        key={upload.key}
                                        upload={upload}
                                        onRetry={() => uploads.retry(upload.key)}
                                        onDismiss={() => uploads.dismiss(upload.key)}
                                    />
                                ))}
                                <AddTile onUpload={openFiles} onLibrary={openPicker} />
                            </ul>
                        </SortableList>
                    </div>
                )}
            </RecordCard>

            {dragOver ? (
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-[3] flex flex-col items-center justify-center gap-1 rounded-lg border-2 border-drag-indicator border-dashed bg-card/95 text-center"
                >
                    <Upload className="size-6 text-drag-indicator" />
                    <p className="font-medium text-body text-foreground">{t("drop.title")}</p>
                    <p className="text-meta text-muted-foreground">{t("drop.hint")}</p>
                </div>
            ) : null}

            <input
                ref={fileInput}
                data-gallery-files=""
                type="file"
                accept="image/*"
                multiple
                hidden
                tabIndex={-1}
                onChange={(event) => {
                    addFiles(event.target.files);
                    event.target.value = "";
                }}
            />

            <MediaPicker
                open={pickerOpen}
                mode="multiple"
                accept="image"
                initialScope={PRODUCT_IMAGES_SCOPE}
                value={ids}
                onOpenChange={setPickerOpen}
                onSelect={onPicked}
            />
            <OverlayTarget target={replacing}>
                {(target, { open }) => (
                    <MediaPicker
                        open={open}
                        mode="single"
                        accept="image"
                        initialScope={PRODUCT_IMAGES_SCOPE}
                        value={null}
                        onOpenChange={(next) => (next ? undefined : setReplacing(null))}
                        onSelect={(selection) => onReplaced(target.id, selection)}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={viewer} identity={() => "viewer"}>
                {(target, { open }) => (
                    <MediaViewer
                        open={open && viewerItems.length > 0}
                        items={viewerItems}
                        activeId={viewerActiveId(ids, viewer?.id ?? target.id)}
                        initialAsideOpen={target.focusAlt}
                        onActiveChange={(id) => setViewer((value) => (value === null ? value : { ...value, id }))}
                        onClose={() => setViewer(null)}
                        renderBadge={(_item, index) =>
                            index === 0 ? (
                                <span className="shrink-0 rounded-sm bg-secondary px-1.5 text-meta text-muted-foreground">
                                    {t("coverShort")}
                                </span>
                            ) : null
                        }
                        renderAside={(item, index) => (
                            <ImageViewerAside
                                key={item.id}
                                mediaId={item.id}
                                index={index}
                                total={ids.length}
                                media={library.data?.get(item.id)}
                                originalUrl={item.src}
                                productName={productName}
                                versionNames={namesOf(item.id)}
                                autoFocusAlt={target.focusAlt && item.id === target.id}
                                onMakeCover={() => cover(item.id)}
                                onReplace={() => setReplacing({ id: item.id })}
                                onRemove={() => {
                                    const at = ids.indexOf(item.id);
                                    const neighbour = ids[at + 1] ?? ids[at - 1];
                                    removeWithUndo(new Set([item.id]));
                                    if (neighbour === undefined) setViewer(null);
                                    else setViewer((value) => (value === null ? value : { ...value, id: neighbour }));
                                }}
                            />
                        )}
                    />
                )}
            </OverlayTarget>
        </div>
    );
}

/** The image the viewer shows: the requested one, or the cover once it left the gallery. */
function viewerActiveId(ids: readonly number[], requested: number): number {
    return ids.includes(requested) ? requested : (ids[0] ?? requested);
}

/**
 * The row above the grid: the count, the soft checks as buttons (each opens the first image that
 * has it), and the drag hint. One fixed height, shared with {@link SelectionBar}, so selecting
 * never moves the grid.
 */
function SummaryBar({
    count,
    issues,
    loading,
    onOpen,
}: {
    count: number;
    issues: ReturnType<typeof summarizeGallery>["issues"];
    loading: boolean;
    onOpen: (id: number) => void;
}) {
    const t = useTranslations("Products.record.images");
    return (
        <div className="flex h-7 min-w-0 items-center gap-1.5 overflow-x-auto text-meta">
            <span className="shrink-0 text-muted-foreground">{t("count", { count })}</span>
            {loading ? null : (
                <>
                    {ISSUE_ORDER.map((issue) => {
                        const entry = issues[issue];
                        if (entry === undefined) return null;
                        const warning = issue !== "notSquare";
                        const Icon = warning ? AlertTriangle : Info;
                        return (
                            <button
                                key={issue}
                                type="button"
                                onClick={() => onOpen(entry.firstId)}
                                title={t("issueOpen")}
                                className={cn(
                                    "inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 font-medium outline-none transition-colors duration-150",
                                    "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
                                    warning
                                        ? "bg-warning-subtle text-warning hover:bg-warning-subtle"
                                        : "bg-secondary text-muted-foreground hover:bg-secondary-hover",
                                )}
                            >
                                <Icon className="size-3" aria-hidden="true" />
                                {t(`issue.${issue}`, { count: entry.count })}
                            </button>
                        );
                    })}
                </>
            )}
            <span className="ms-auto hidden shrink-0 text-faint sm:inline">{t("dragHint")}</span>
        </div>
    );
}

function SelectionBar({
    count,
    onMoveToFront,
    onRemove,
    onClear,
}: {
    count: number;
    onMoveToFront: () => void;
    onRemove: () => void;
    onClear: () => void;
}) {
    const t = useTranslations("Products.record.images.selection");
    return (
        <div
            className="flex h-7 items-center gap-1 rounded-md bg-selected ps-2.5 pe-1 text-meta"
            role="toolbar"
            aria-label={t("count", { count })}
        >
            <span className="me-auto font-medium text-foreground tabular-nums">{t("count", { count })}</span>
            <Button type="button" variant="ghost" size="xs" onClick={onMoveToFront}>
                <ArrowUpToLine aria-hidden="true" />
                {t("moveToFront")}
            </Button>
            <Button type="button" variant="ghost" size="xs" tone="danger" onClick={onRemove}>
                <X aria-hidden="true" />
                {t("remove")}
            </Button>
            <Button type="button" variant="ghost" size="xs" onClick={onClear}>
                {t("clear")}
            </Button>
        </div>
    );
}
