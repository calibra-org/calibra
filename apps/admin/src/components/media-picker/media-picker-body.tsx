"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { EmptyState } from "#/components/empty-state";
import {
    ALL_SCOPE,
    liveScope,
    type MediaDateSelection,
    type MediaScope,
    type MediaSort,
    scopeFolderId,
} from "#/components/media-library/library-model";
import { mediaEmptyKind } from "#/components/media-library/media-empty";
import { MediaFilterChips } from "#/components/media-library/media-filter-chips";
import { MediaFolderRail } from "#/components/media-library/media-folder-rail";
import { MediaGrid } from "#/components/media-library/media-grid";
import { MediaGridSkeleton } from "#/components/media-library/media-grid-skeleton";
import type { MediaGridPick } from "#/components/media-library/media-pick-tile";
import { MediaToolbar } from "#/components/media-library/media-toolbar";
import { useMediaInfiniteList, useMediaOverview, useMediaRowsByIds } from "#/components/media-library/queries";
import { formatFileSize, type MediaTypeFilter } from "#/components/media-library/types";
import { useUploadQueue } from "#/components/media-library/use-upload-queue";
import { MediaViewer } from "#/components/media-viewer/media-viewer";
import { Button, IconButton } from "#/components/ui/button";
import { DialogClose, DialogTitle } from "#/components/ui/dialog";
import { toast } from "#/components/ui/toast";
import { ArrowStart, CheckSquare, Upload, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { mediaVariantUrl } from "#/lib/media-variants";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import type { MediaPickerProps } from "./media-picker";
import { MediaPickerFooter } from "./media-picker-footer";
import { MediaPickerUploads } from "./media-picker-uploads";
import { readRememberedScope, rememberScope, startScope } from "./scope-memory";
import {
    acceptedType,
    acceptsFile,
    acceptsMedia,
    acceptTypeOptions,
    addUploaded,
    allSelected,
    fileInputAccept,
    type MediaPickerMode,
    rememberRows,
    removeFromSelection,
    selectionFromValue,
    selectionOrder,
    selectionToRows,
    toggleAll,
    toggleSelection,
} from "./selection-model";

const SEARCH_DEBOUNCE_MS = 250;

/**
 * The picker's contents, loaded apart from the dialog shell (`media-picker.tsx`) so the forms that
 * merely hold a picker (an image field, a gallery) don't ship the library in their first load.
 * Mounts with the dialog, so every opening starts fresh from `value`.
 */
export function MediaPickerBody({ mode, value, onOpenChange, onSelect, accept = "any", initialScope, title }: MediaPickerProps) {
    const t = useTranslations("MediaPicker");
    const reasons = useTranslations("Common.reasons");
    const tTypes = useTranslations("Media.mediaTypes");
    const tCommon = useTranslations("Common");
    const locale = useLocale() as Locale;
    const multiple = mode === "multiple";

    /** Fresh per opening (the body mounts with the dialog). */
    const [initialIds] = useState(() => selectionFromValue(value));
    const [selectedIds, setSelectedIds] = useState<number[]>(() => (multiple ? initialIds : initialIds.slice(0, 1)));
    const [scope, setScope] = useState<MediaScope>(() => startScope(initialScope, readRememberedScope()));
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [type, setType] = useState<MediaTypeFilter>("all");
    const [date, setDate] = useState<MediaDateSelection | null>(null);
    const [sort, setSort] = useState<MediaSort>("newest");
    const [railOpen, setRailOpen] = useState(true);
    const [reviewing, setReviewing] = useState(false);
    const [preview, setPreview] = useState<AdminMedia | null>(null);
    /** Rows the operator chose (or uploaded) here, so the selection resolves after its folder is left. */
    const [touched, setTouched] = useState<ReadonlyMap<number, AdminMedia>>(() => new Map());

    useEffect(() => {
        const id = window.setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS);
        return () => window.clearTimeout(id);
    }, [search]);

    const overviewQuery = useMediaOverview();
    const overview = overviewQuery.data;
    /** A remembered folder that was deleted since falls back to everything. */
    const shownScope = liveScope(scope, overview);

    const query = useMediaInfiniteList({
        q: debouncedSearch.length > 0 ? debouncedSearch : undefined,
        type: acceptedType(accept, type),
        scope: shownScope,
        date: date?.filter ?? null,
        sort,
    });
    const rows = query.items;
    /** The preselected files, by id: most of a gallery sits further down the library than page 1. */
    const preselected = useMediaRowsByIds(initialIds);

    const known = useMemo(
        () =>
            rememberRows(rememberRows(new Map(preselected.data?.map((row) => [row.id, row]) ?? []), rows), [...touched.values()]),
        [preselected.data, rows, touched],
    );
    const selectedRows = useMemo(() => selectionToRows(selectedIds, [...known.values()]), [known, selectedIds]);
    const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
    const order = useMemo(() => selectionOrder(selectedIds), [selectedIds]);
    /** Still fetching preselected rows the confirm must hand back. */
    const resolving = selectedRows.length < selectedIds.length && preselected.isPending && initialIds.length > 0;

    const remember = useCallback((list: readonly AdminMedia[]) => setTouched((current) => rememberRows(current, list)), []);

    const changeScope = useCallback((next: MediaScope) => {
        setScope(next);
        setReviewing(false);
        rememberScope(next);
    }, []);

    const confirm = useCallback(
        (picked: readonly AdminMedia[]) => {
            if (picked.length === 0) return;
            if (multiple) onSelect([...picked]);
            else if (picked[0] !== undefined) onSelect(picked[0]);
            onOpenChange(false);
        },
        [multiple, onOpenChange, onSelect],
    );

    const toggle = useCallback(
        (id: number) => {
            const row = rows.find((entry) => entry.id === id) ?? known.get(id);
            if (row !== undefined) remember([row]);
            setSelectedIds((current) => toggleSelection(current, id, mode));
        },
        [known, mode, remember, rows],
    );

    const pickable = useMemo(() => rows.filter((row) => acceptsMedia(accept, row)), [accept, rows]);
    const pageIds = useMemo(() => pickable.map((row) => row.id), [pickable]);
    const pageAllSelected = allSelected(selectedIds, pageIds);
    const selectAll = useCallback(() => {
        remember(pickable);
        setSelectedIds((current) => toggleAll(current, pageIds, mode));
    }, [mode, pageIds, pickable, remember]);

    /** Uploads go into the folder on screen and are chosen as they land. */
    const onUploaded = useCallback(
        (row: AdminMedia) => {
            remember([row]);
            setSelectedIds((current) => addUploaded(current, row.id, mode));
        },
        [mode, remember],
    );
    const uploads = useUploadQueue({ active: true, folderId: scopeFolderId(shownScope), onUploaded });
    const fileInputRef = useRef<HTMLInputElement>(null);
    const addFiles = useCallback(
        (files: FileList | readonly File[]) => {
            const list = Array.from(files);
            const fitting = list.filter((file) => acceptsFile(accept, file));
            const rejected = list.length - fitting.length;
            if (rejected > 0) {
                toast.add({
                    title: t("rejected", {
                        count: formatNumber(rejected, locale),
                        kind: tTypes(accept as Parameters<typeof tTypes>[0]),
                    }),
                    timeout: 4000,
                    data: { tone: "error" },
                });
            }
            /** One choice takes one file: the first that fits. */
            const queued = multiple ? fitting : fitting.slice(0, 1);
            if (queued.length > 0) {
                setReviewing(false);
                uploads.addFiles(queued);
            }
        },
        [accept, locale, multiple, t, tTypes, uploads],
    );

    const pick = useMemo<MediaGridPick>(
        () => ({
            mode,
            order,
            onPick: multiple ? undefined : (row) => confirm([row]),
            onPreview: setPreview,
            onSelectAll: multiple ? selectAll : undefined,
        }),
        [confirm, mode, multiple, order, selectAll],
    );

    const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
    const loadMore = useCallback(() => {
        if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
    }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

    const isFiltering =
        debouncedSearch.length > 0 ||
        (accept === "any" && type !== "all") ||
        date !== null ||
        (shownScope.kind === "group" && shownScope.group !== "unused");
    const emptyKind = mediaEmptyKind(
        isFiltering,
        shownScope.kind === "folder" ? "folder" : shownScope.kind === "group" && shownScope.group === "unused" ? "unused" : null,
    );
    const clearFilters = useCallback(() => {
        setSearch("");
        setType("all");
        setDate(null);
        changeScope(ALL_SCOPE);
    }, [changeScope]);

    const folderName =
        shownScope.kind === "folder" ? overview?.folders.find((folder) => folder.id === shownScope.id)?.name : undefined;
    const { dragOver, dropHandlers } = useFileDropZone(addFiles);

    const uploadsPending = uploads.queue.some((entry) => entry.status !== "uploaded");

    /** What the scrolling area shows: the review, the first-load skeleton, or the library's grid. */
    const renderGrid = () => {
        if (reviewing) {
            if (selectedRows.length === 0) {
                return (
                    <EmptyState
                        size="page"
                        className="flex-1"
                        illustration="media"
                        title={t("reviewEmpty.title")}
                        description={t("reviewEmpty.description")}
                    />
                );
            }
            return (
                <MediaGrid
                    rows={selectedRows}
                    selectedIds={selectedSet}
                    activeId={null}
                    bulkMode
                    locale={locale}
                    isLoading={false}
                    emptyKind="empty"
                    canLoadMore={false}
                    isLoadingMore={false}
                    onTileOpen={setPreview}
                    onTileToggle={toggle}
                    onLoadMore={loadMore}
                    pick={pick}
                    columnsClassName={PICKER_COLUMNS}
                />
            );
        }
        if (query.isError) {
            return (
                <EmptyState
                    size="page"
                    className="flex-1"
                    description={tCommon("errorLoading")}
                    action={{ label: tCommon("retry"), onClick: () => void query.refetch() }}
                />
            );
        }
        if (query.isPending && rows.length === 0) {
            return <MediaGridSkeleton view="grid" columnsClassName={PICKER_COLUMNS} count={15} />;
        }
        /** An empty folder that is receiving files shows the upload tiles alone, not «این پوشه خالی است». */
        if (pickable.length === 0 && uploadsPending) return null;
        return (
            <MediaGrid
                rows={pickable}
                selectedIds={selectedSet}
                activeId={null}
                bulkMode
                locale={locale}
                isLoading={query.isPending}
                emptyKind={emptyKind}
                canLoadMore={query.hasNextPage}
                isLoadingMore={query.isFetchingNextPage}
                onTileOpen={setPreview}
                onTileToggle={toggle}
                onLoadMore={loadMore}
                onUpload={() => fileInputRef.current?.click()}
                onClearFilters={clearFilters}
                pick={pick}
                columnsClassName={PICKER_COLUMNS}
            />
        );
    };

    return (
        <>
            <header className="flex h-12 shrink-0 items-center gap-2 border-border border-b ps-4 pe-2">
                <DialogTitle className="min-w-0 flex-1 truncate font-semibold text-body">
                    {title ?? (multiple ? t("titleMultiple") : t("titleSingle"))}
                </DialogTitle>
                <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                    <Upload aria-hidden="true" />
                    {t("upload")}
                </Button>
                <input
                    ref={fileInputRef}
                    type="file"
                    multiple={multiple}
                    accept={fileInputAccept(accept)}
                    className="hidden"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={(event) => {
                        if (event.target.files) addFiles(event.target.files);
                        event.target.value = "";
                    }}
                />
                <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />
                <DialogClose
                    render={(closeProps) => (
                        <IconButton {...closeProps} type="button" variant="ghost" size="sm" aria-label={t("buttons.cancel")}>
                            <X aria-hidden="true" />
                        </IconButton>
                    )}
                />
            </header>

            <div className="flex min-h-0 flex-1">
                {railOpen ? (
                    <aside className="custom-scrollbar hidden w-56 shrink-0 overflow-y-auto border-border-subtle border-e p-2 md:block">
                        <MediaFolderRail overview={overview} scope={shownScope} onScopeChange={changeScope} editable={false} />
                    </aside>
                ) : null}

                <section
                    aria-label={multiple ? t("titleMultiple") : t("titleSingle")}
                    className="relative flex min-h-0 min-w-0 flex-1 flex-col"
                    {...dropHandlers}
                >
                    {reviewing ? (
                        <div className="flex min-h-11 shrink-0 items-center gap-2 border-border-subtle border-b px-3 py-3">
                            <Button type="button" variant="ghost" size="sm" onClick={() => setReviewing(false)}>
                                <ArrowStart aria-hidden="true" />
                                <span className="max-sm:sr-only">{t("back")}</span>
                            </Button>
                            <h3 className="min-w-0 truncate font-medium text-ui">
                                {t("selectedView", { count: formatNumber(selectedIds.length, locale) })}
                            </h3>
                            {selectedIds.length > 0 ? (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="ms-auto"
                                    onClick={() => setSelectedIds([])}
                                >
                                    {t("clearSelection")}
                                </Button>
                            ) : null}
                        </div>
                    ) : (
                        <div className="flex shrink-0 flex-col gap-2 border-border-subtle border-b px-3 py-3">
                            <MediaToolbar
                                search={search}
                                onSearchChange={setSearch}
                                type={acceptedType(accept, type)}
                                onTypeChange={setType}
                                typeOptions={acceptTypeOptions(accept)}
                                date={date}
                                onDateChange={setDate}
                                sort={sort}
                                onSortChange={setSort}
                                scope={shownScope}
                                onScopeChange={changeScope}
                                overview={overview}
                                railOpen={railOpen}
                                onRailToggle={() => setRailOpen((current) => !current)}
                                end={
                                    multiple ? (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabledReason={pageIds.length === 0 ? reasons("nothingToSelect") : undefined}
                                            onClick={selectAll}
                                            aria-pressed={pageAllSelected}
                                            title={pageAllSelected ? t("deselectAll") : t("selectAll")}
                                        >
                                            <CheckSquare aria-hidden="true" />
                                            <span className="max-sm:sr-only">
                                                {pageAllSelected ? t("deselectAll") : t("selectAll")}
                                            </span>
                                        </Button>
                                    ) : undefined
                                }
                                locale={locale}
                            />
                            <MediaFilterChips
                                scope={shownScope}
                                type={accept === "any" ? type : "all"}
                                date={date}
                                search={search}
                                overview={overview}
                                onClearScope={() => changeScope(ALL_SCOPE)}
                                onClearType={() => setType("all")}
                                onClearDate={() => setDate(null)}
                                onClearSearch={() => setSearch("")}
                                onClearAll={clearFilters}
                            />
                        </div>
                    )}

                    <div
                        className={cn(
                            "custom-scrollbar @container relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3",
                            "transition-opacity duration-(--duration-regular) ease-out motion-reduce:transition-none",
                            !reviewing && query.isPlaceholderData && "opacity-60 delay-150",
                        )}
                        aria-busy={(!reviewing && query.isPlaceholderData) || undefined}
                    >
                        {reviewing ? null : (
                            <MediaPickerUploads
                                queue={uploads.queue}
                                columnsClassName={PICKER_COLUMNS}
                                onDismiss={uploads.removeEntry}
                            />
                        )}
                        {renderGrid()}
                    </div>

                    {dragOver ? (
                        <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-2 z-10 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-drag-indicator border-dashed bg-drop-target text-foreground"
                        >
                            <Upload className="size-6 text-muted-foreground" aria-hidden="true" />
                            <p className="font-medium text-ui">
                                {folderName === undefined ? t("dropHere") : t("dropHereFolder", { name: folderName })}
                            </p>
                        </div>
                    ) : null}
                </section>
            </div>

            <MediaPickerFooter
                mode={mode}
                selected={selectedRows}
                count={selectedIds.length}
                reviewing={reviewing}
                resolving={resolving}
                onReviewChange={setReviewing}
                onRemove={(id) => setSelectedIds((current) => removeFromSelection(current, id))}
                onCancel={() => onOpenChange(false)}
                onConfirm={() => confirm(selectedRows)}
            />

            <OverlayTarget target={preview} identity={(row) => row.id}>
                {(row, { open }) => (
                    <MediaViewer
                        open={open}
                        items={[
                            {
                                id: row.id,
                                src: row.url,
                                preview: mediaVariantUrl(row, "large"),
                                alt: row.alt,
                                label: row.title || row.filename,
                                width: row.width,
                                height: row.height,
                            },
                        ]}
                        activeId={row.id}
                        onActiveChange={() => undefined}
                        onClose={() => setPreview(null)}
                        initialAsideOpen
                        renderAside={() => (
                            <PreviewBar
                                row={row}
                                mode={mode}
                                selected={selectedSet.has(row.id)}
                                onToggle={() => toggle(row.id)}
                                onPick={() => confirm([row])}
                            />
                        )}
                    />
                )}
            </OverlayTarget>
        </>
    );
}

/** The picker's columns follow its own width (container queries), not the viewport's. */
const PICKER_COLUMNS = "grid-cols-2 @md:grid-cols-3 @2xl:grid-cols-4 @4xl:grid-cols-5 @6xl:grid-cols-6";

interface PreviewBarProps {
    row: AdminMedia;
    mode: MediaPickerMode;
    selected: boolean;
    onToggle: () => void;
    onPick: () => void;
}

/** Under the preview: the file's name and facts, and the choice (pick at once in single mode). */
function PreviewBar({ row, mode, selected, onToggle, onPick }: PreviewBarProps) {
    const t = useTranslations("MediaPicker");
    const locale = useLocale() as Locale;
    const facts = [
        row.width !== null && row.height !== null
            ? `${formatNumber(row.width, locale)} × ${formatNumber(row.height, locale)}`
            : null,
        row.sizeBytes === null ? null : formatFileSize(row.sizeBytes, locale),
    ].filter((fact): fact is string => fact !== null);
    return (
        <div className="flex items-center gap-3 px-2 pt-1 pb-1">
            <div className="min-w-0 flex-1">
                <bdi className="block truncate font-medium text-ui">{row.title ?? row.filename}</bdi>
                {facts.length > 0 ? (
                    <p className="flex items-center gap-1.5 text-meta text-muted-foreground tabular-nums">
                        {facts.map((fact, index) => (
                            <span key={fact} className="contents">
                                {index > 0 ? <span aria-hidden="true">·</span> : null}
                                <bdi dir="ltr">{fact}</bdi>
                            </span>
                        ))}
                    </p>
                ) : null}
            </div>
            {mode === "single" ? (
                <Button type="button" variant="primary" size="sm" onClick={onPick}>
                    {t("previewPick")}
                </Button>
            ) : (
                // oxlint-disable-next-line raayti/single-primary-action -- the lightbox's own action: single and multi mode never render together, and the picker's footer primary sits under the lightbox's scrim
                <Button type="button" variant={selected ? "outline" : "primary"} size="sm" onClick={onToggle}>
                    {selected ? t("previewDeselect") : t("previewSelect")}
                </Button>
            )}
        </div>
    );
}

/**
 * Files dragged from the computer over the grid: an overlay names where they will land, a drop
 * queues them. Tiles dragged inside the page (no `Files` type) are ignored.
 */
function useFileDropZone(onFiles: (files: FileList) => void) {
    const [dragOver, setDragOver] = useState(false);
    const depth = useRef(0);
    const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes("Files");
    const dropHandlers = {
        onDragEnter: (event: DragEvent<HTMLElement>) => {
            if (!carriesFiles(event)) return;
            event.preventDefault();
            depth.current += 1;
            setDragOver(true);
        },
        onDragOver: (event: DragEvent<HTMLElement>) => {
            if (!carriesFiles(event)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
        },
        onDragLeave: (event: DragEvent<HTMLElement>) => {
            if (!carriesFiles(event)) return;
            depth.current = Math.max(0, depth.current - 1);
            if (depth.current === 0) setDragOver(false);
        },
        onDrop: (event: DragEvent<HTMLElement>) => {
            if (!carriesFiles(event)) return;
            event.preventDefault();
            depth.current = 0;
            setDragOver(false);
            if (event.dataTransfer.files.length > 0) onFiles(event.dataTransfer.files);
        },
    };
    return { dragOver, dropHandlers };
}
