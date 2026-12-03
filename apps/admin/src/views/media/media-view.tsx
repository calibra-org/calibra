"use client";

import { FillPage, fillFrameClass, fillGrowClass, OverlayTarget, StableHeight } from "@raayti/panel-kit";
import { lazyComponent } from "@raayti/panel-kit/lazy-module";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import {
    ALL_SCOPE,
    buildFolderTree,
    type MediaDateSelection,
    type MediaFolder,
    type MediaScope,
    type MediaSort,
    scopeFromSearch,
    writeScope,
} from "#/components/media-library/library-model";
import { mediaEmptyKind } from "#/components/media-library/media-empty";
import { MediaFilterChips } from "#/components/media-library/media-filter-chips";
import { MediaFolderRail } from "#/components/media-library/media-folder-rail";
import { MediaGrid } from "#/components/media-library/media-grid";
import { MediaGridSkeleton } from "#/components/media-library/media-grid-skeleton";
import { MediaToolbar } from "#/components/media-library/media-toolbar";
import {
    useBulkDeleteMedia,
    useDeleteMedia,
    useMedia,
    useMediaInfiniteList,
    useMediaOverview,
    useMediaReferences,
    useMoveMedia,
    useUpdateMedia,
} from "#/components/media-library/queries";
import { groupReferences, type MediaUsage } from "#/components/media-library/references";
import type { MediaTypeFilter, MediaViewMode } from "#/components/media-library/types";
import { UploadDropzone } from "#/components/media-library/upload-dropzone";
import { PageHeader } from "#/components/PageHeader";
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "#/components/ui/alert-dialog";
import { BulkSelectionBar } from "#/components/ui/bulk-selection-bar";
import { Button } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { EmptyState } from "#/components/ui/empty-state";
import { Kbd } from "#/components/ui/kbd";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { toast } from "#/components/ui/toast";
import { CheckSquare, Download, Folder, FolderInput, Inbox, LayoutGrid, List, Trash2, Upload, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { MediaList } from "./media-list";

interface MediaViewProps {
    /**
     * Numeric id forwarded from the `/media/{id}` deep-link page. When present the workbench mounts
     * with the details sheet pre-opened over the matching row; the row is resolved client-side
     * (`useMedia`) so the link stays shareable even when the row isn't on the first list page.
     */
    openId?: number;
}

/**
 * The media sheet loads apart from the grid (its preview, form, «کاربردها» and lightbox are not
 * needed for the first paint). `preload` starts the download as soon as the page runs, so a click
 * opens it at once; a deep link (`/media/[id]`) waits only for this one chunk.
 */
const MediaDetailsModal = lazyComponent(
    () => import("./media-details-modal").then((module) => module.MediaDetailsModal),
    () => null,
    { preload: true },
);

const SEARCH_DEBOUNCE_MS = 250;
/** Per-viewer convenience: whether the folder rail is shown (browser storage, safe to lose). */
const RAIL_STORAGE_KEY = "raayti.media.rail";

/** In-memory fallback (and change signal) when storage is blocked. */
let railOpenMemory = true;
const railListeners = new Set<() => void>();

function readRailOpen(): boolean {
    try {
        const stored = window.localStorage.getItem(RAIL_STORAGE_KEY);
        return stored === null ? railOpenMemory : stored !== "closed";
    } catch {
        return railOpenMemory;
    }
}

function writeRailOpen(open: boolean): void {
    railOpenMemory = open;
    try {
        window.localStorage.setItem(RAIL_STORAGE_KEY, open ? "open" : "closed");
    } catch {
        /** Storage blocked (private window): the in-memory value holds for this visit. */
    }
    for (const listener of railListeners) listener();
}

function subscribeRailOpen(listener: () => void): () => void {
    railListeners.add(listener);
    return () => railListeners.delete(listener);
}

/**
 * The rail preference as an external store: the server (and hydration) render it open, then the
 * stored choice applies with no mismatch and no effect-driven second render.
 */
function useRailOpen(): boolean {
    return useSyncExternalStore(subscribeRailOpen, readRailOpen, () => true);
}

/**
 * The media library (`/media`). The grid stays the default view; around it:
 *
 * - **Folder rail** (inline start, collapsible; a select on phones): all files, unfiled, the owner's
 *   folders (two levels, drag to reorder, drop tiles to file them) and the smart groups computed
 *   from where files are used. The selection lives in `?folder=` / `?group=`.
 * - **Toolbar**: search (name, title, alt text), type, a Jalali date menu (presets, recent months,
 *   years, a custom range), sort; active filters show as removable chips under it.
 * - **Exact counts** from `GET media/overview` in the header and the rail (the old subtitle split
 *   images / files from the 60 loaded rows, so it read «۶۰ تصویر · ۵٬۲۹۴ فایل دیگر»).
 * - **Selection**: move to a folder, download, delete (warning with how many are in use).
 * - **Keyboard**: arrows move between tiles, Enter opens the sheet; J / K step inside it.
 * - Uploads go into the folder on screen.
 */
export function MediaView({ openId }: MediaViewProps) {
    const t = useTranslations("Media");
    const tLibrary = useTranslations("Media.library");
    const tBulkBar = useTranslations("Media.bulk");
    const tBulk = useTranslations("Media.bulkDeleteDialog");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const searchParams = useSearchParams();

    const initialView: MediaViewMode = searchParams.get("view") === "list" ? "list" : "grid";
    const [view, setView] = useState<MediaViewMode>(initialView);
    const [scope, setScope] = useState<MediaScope>(() => scopeFromSearch(searchParams));
    const railOpen = useRailOpen();
    const [bulkMode, setBulkMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
    const [activeId, setActiveId] = useState<number | null>(openId ?? null);
    const [uploadOpen, setUploadOpen] = useState(false);
    const [pendingDeleteRow, setPendingDeleteRow] = useState<AdminMedia | null>(null);
    const [pendingBulkDelete, setPendingBulkDelete] = useState(false);

    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [type, setType] = useState<MediaTypeFilter>("all");
    const [date, setDate] = useState<MediaDateSelection | null>(null);
    const [sort, setSort] = useState<MediaSort>("newest");

    useEffect(() => {
        const id = window.setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS);
        return () => window.clearTimeout(id);
    }, [search]);

    /**
     * Infinite list: the filters are the query key (a change starts again from page 1), and
     * "Load more" fetches the next fixed-size page instead of growing `limit`.
     */
    const query = useMediaInfiniteList({
        q: debouncedSearch.length > 0 ? debouncedSearch : undefined,
        type,
        scope,
        date: date?.filter ?? null,
        sort,
    });
    const overviewQuery = useMediaOverview();
    const overview = overviewQuery.data;

    const rows = query.items;
    const total = query.total;
    const canLoadMore = query.hasNextPage;
    const isLoadingMore = query.isFetchingNextPage;

    /** `?view=` and `?folder=` / `?group=` follow the screen (replace, so Back leaves the library). */
    const replaceSearch = useCallback(
        (params: URLSearchParams) => {
            const queryString = params.toString();
            const pathname = window.location.pathname;
            router.replace((queryString.length > 0 ? `${pathname}?${queryString}` : pathname) as never);
        },
        [router],
    );

    const handleViewChange = useCallback(
        (next: MediaViewMode) => {
            setView(next);
            const params = new URLSearchParams(window.location.search);
            if (next === "grid") params.delete("view");
            else params.set("view", next);
            replaceSearch(params);
        },
        [replaceSearch],
    );

    const handleScopeChange = useCallback(
        (next: MediaScope) => {
            setScope(next);
            setSelectedIds(new Set());
            replaceSearch(writeScope(new URLSearchParams(window.location.search), next));
        },
        [replaceSearch],
    );

    const handleRailToggle = useCallback(() => writeRailOpen(!readRailOpen()), []);

    const handleToggleSelect = useCallback((id: number) => {
        setSelectedIds((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const handleToggleAll = useCallback(() => {
        setSelectedIds((current) => {
            const allSelected = rows.length > 0 && rows.every((row) => current.has(row.id));
            const next = new Set(current);
            for (const row of rows) {
                if (allSelected) next.delete(row.id);
                else next.add(row.id);
            }
            return next;
        });
    }, [rows]);

    const handleBulkCancel = useCallback(() => {
        setSelectedIds(new Set());
        setBulkMode(false);
    }, []);

    const handleBulkModeChange = useCallback((next: boolean) => {
        setBulkMode(next);
        if (!next) setSelectedIds(new Set());
    }, []);

    const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
    const handleLoadMore = useCallback(() => {
        if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
    }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

    const handleOpen = useCallback((row: AdminMedia) => setActiveId(row.id), []);
    const handleCloseModal = useCallback(() => setActiveId(null), []);

    const activeRowFromList = useMemo(() => rows.find((row) => row.id === activeId) ?? null, [rows, activeId]);

    /**
     * Resolve the open row when it isn't in the currently loaded list window — the deep-link case
     * where `/media/{id}` points at a row on a later page. The fetch is skipped (`enabled: false`
     * inside the hook) whenever the row is already in `rows`, so the common path stays a no-op.
     */
    const detailQuery = useMedia(activeRowFromList === null ? activeId : null);
    const activeRow = activeRowFromList ?? detailQuery.data ?? null;

    const activeIndex = activeRow === null ? -1 : rows.findIndex((row) => row.id === activeRow.id);
    const canPrev = activeIndex > 0;
    const canNext = activeIndex >= 0 && activeIndex < rows.length - 1;

    const handlePrev = useCallback(() => {
        if (activeIndex <= 0) return;
        setActiveId(rows[activeIndex - 1]?.id ?? null);
    }, [activeIndex, rows]);

    const handleNext = useCallback(() => {
        if (activeIndex < 0 || activeIndex >= rows.length - 1) return;
        setActiveId(rows[activeIndex + 1]?.id ?? null);
    }, [activeIndex, rows]);

    const updateMutation = useUpdateMedia();
    const deleteMutation = useDeleteMedia();
    const bulkDeleteMutation = useBulkDeleteMedia();
    const moveMutation = useMoveMedia();

    const handleModalSave = useCallback(
        async (patch: { title?: string | null; alt?: string | null; caption?: string | null; description?: string | null }) => {
            if (activeRow === null) return;
            await updateMutation.mutateAsync({ id: activeRow.id, ...patch });
        },
        [activeRow, updateMutation],
    );

    const handleModalDelete = useCallback(() => {
        if (activeRow !== null) setPendingDeleteRow(activeRow);
    }, [activeRow]);

    /** File items in a folder (from a drop on the rail or the selection bar's «انتقال به پوشه»). */
    const moveTo = useCallback(
        (ids: number[], folder: MediaFolder | null) => {
            moveMutation.mutate(
                { ids, folderId: folder?.id ?? null },
                {
                    onSuccess: (moved) => {
                        const count = formatNumber(moved, locale);
                        toast.add({
                            title:
                                folder === null
                                    ? tLibrary("unfiledMoved", { count })
                                    : tLibrary("moved", { count, name: folder.name }),
                            timeout: 2500,
                            data: { tone: "success" },
                        });
                        setSelectedIds((current) => (ids.some((id) => current.has(id)) ? new Set() : current));
                    },
                    onError: (error) =>
                        toast.add({
                            title: proxyErrorMessage(error) ?? tLibrary("moveFailed"),
                            timeout: 4000,
                            data: { tone: "error" },
                        }),
                },
            );
        },
        [locale, moveMutation, tLibrary],
    );

    const handleListEdit = useCallback((row: AdminMedia) => setActiveId(row.id), []);
    const handleListDelete = useCallback((row: AdminMedia) => setPendingDeleteRow(row), []);
    const handleListView = useCallback((row: AdminMedia) => {
        window.open(row.url, "_blank", "noopener");
    }, []);
    const handleListCopyUrl = useCallback(
        async (row: AdminMedia) => {
            try {
                await navigator.clipboard.writeText(row.url);
                toast.add({ title: t("modal.copyToast"), timeout: 2000, data: { tone: "success" } });
            } catch {
                toast.add({ title: t("modal.saveFailedToast"), timeout: 3000, data: { tone: "error" } });
            }
        },
        [t],
    );

    const handleListDownload = useCallback((row: AdminMedia) => triggerDownload(row.url, row.filename), []);

    const handleBulkDownload = useCallback(() => {
        for (const row of rows) if (selectedIds.has(row.id)) triggerDownload(row.url, row.filename);
    }, [rows, selectedIds]);

    const confirmDelete = useCallback(() => {
        if (pendingDeleteRow === null) return;
        const id = pendingDeleteRow.id;
        deleteMutation.mutate(
            { id },
            {
                onSettled: () => {
                    setPendingDeleteRow(null);
                    if (activeId === id) setActiveId(null);
                    setSelectedIds((current) => {
                        if (!current.has(id)) return current;
                        const next = new Set(current);
                        next.delete(id);
                        return next;
                    });
                },
            },
        );
    }, [activeId, deleteMutation, pendingDeleteRow]);

    const confirmBulkDelete = useCallback(() => {
        const ids = [...selectedIds];
        if (ids.length === 0) {
            setPendingBulkDelete(false);
            return;
        }
        bulkDeleteMutation.mutate(
            { ids },
            {
                onSettled: () => {
                    setPendingBulkDelete(false);
                    if (activeId !== null && ids.includes(activeId)) setActiveId(null);
                    setSelectedIds(new Set());
                    setBulkMode(false);
                },
            },
        );
    }, [activeId, bulkDeleteMutation, selectedIds]);

    /** Selected files that something in the shop uses (the bulk delete warns with this). */
    const selectedInUse = useMemo(
        () => rows.filter((row) => selectedIds.has(row.id) && (row.usageCount ?? 0) > 0).length,
        [rows, selectedIds],
    );

    /** The unused group showing nothing is good news, not a filter that hid everything. */
    const isFiltering =
        debouncedSearch.length > 0 || type !== "all" || date !== null || (scope.kind === "group" && scope.group !== "unused");
    const emptyKind = mediaEmptyKind(isFiltering, emptyScope(scope));
    const currentFolderId = scope.kind === "folder" ? scope.id : null;

    const clearAll = useCallback(() => {
        setSearch("");
        setType("all");
        setDate(null);
        handleScopeChange(ALL_SCOPE);
    }, [handleScopeChange]);

    const gridOrList =
        view === "grid" ? (
            <MediaGrid
                rows={rows}
                selectedIds={selectedIds}
                activeId={activeId}
                bulkMode={bulkMode}
                locale={locale}
                isLoading={query.isPending}
                emptyKind={emptyKind}
                canLoadMore={canLoadMore}
                isLoadingMore={isLoadingMore}
                onUpload={() => setUploadOpen(true)}
                onClearFilters={clearAll}
                onTileOpen={handleOpen}
                onTileToggle={handleToggleSelect}
                onLoadMore={handleLoadMore}
            />
        ) : (
            <MediaList
                rows={rows}
                selectedIds={selectedIds}
                activeId={activeId}
                bulkMode={bulkMode}
                locale={locale}
                isLoading={query.isPending}
                emptyKind={emptyKind}
                canLoadMore={canLoadMore}
                isLoadingMore={isLoadingMore}
                onUpload={() => setUploadOpen(true)}
                onClearFilters={clearAll}
                onRowOpen={handleOpen}
                onRowToggle={handleToggleSelect}
                onToggleAll={handleToggleAll}
                onEdit={handleListEdit}
                onDelete={handleListDelete}
                onView={handleListView}
                onCopyUrl={handleListCopyUrl}
                onDownload={handleListDownload}
                onLoadMore={handleLoadMore}
            />
        );

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={t("title")}
                subtitle={
                    /** A no-break space holds the line's height until the exact counts land (a `<p>` cannot hold a skeleton `<div>`). */
                    overview === undefined
                        ? "\u00A0"
                        : t("subtitleStats", {
                              total: formatNumber(overview.total, locale),
                              images: formatNumber(overview.images, locale),
                              files: formatNumber(overview.files, locale),
                          })
                }
                primaryAction={
                    <Button variant="primary" size="sm" type="button" onClick={() => setUploadOpen(true)}>
                        <Upload aria-hidden="true" />
                        {t("addButton")}
                    </Button>
                }
            />

            <div
                className={cn(
                    "flex min-h-0 overflow-hidden rounded-lg border border-border bg-card",
                    fillGrowClass,
                    "fill-page:flex-row",
                )}
            >
                {railOpen ? (
                    <aside className="custom-scrollbar hidden w-60 shrink-0 overflow-y-auto border-border-subtle border-e p-2 md:block">
                        <MediaFolderRail
                            overview={overview}
                            scope={scope}
                            onScopeChange={handleScopeChange}
                            onDropFiles={moveTo}
                        />
                    </aside>
                ) : null}

                <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3">
                    <MediaToolbar
                        search={search}
                        onSearchChange={setSearch}
                        type={type}
                        onTypeChange={setType}
                        date={date}
                        onDateChange={setDate}
                        sort={sort}
                        onSortChange={setSort}
                        scope={scope}
                        onScopeChange={handleScopeChange}
                        overview={overview}
                        railOpen={railOpen}
                        onRailToggle={handleRailToggle}
                        end={
                            <LibraryViewControls
                                view={view}
                                onViewChange={handleViewChange}
                                bulkMode={bulkMode}
                                onBulkModeChange={handleBulkModeChange}
                            />
                        }
                        locale={locale}
                    />

                    <MediaFilterChips
                        scope={scope}
                        type={type}
                        date={date}
                        search={search}
                        overview={overview}
                        onClearScope={() => handleScopeChange(ALL_SCOPE)}
                        onClearType={() => setType("all")}
                        onClearDate={() => setDate(null)}
                        onClearSearch={() => setSearch("")}
                        onClearAll={clearAll}
                    />

                    {/**
                     * A filter / search switch keeps the previous rows (dimmed) at a frozen height until
                     * the next page lands, then eases to the new height; "Load more" grows the same way
                     * without dimming the rows already on screen.
                     */}
                    <StableHeight
                        busy={query.isPlaceholderData}
                        hold={!query.isPending && rows.length === 0}
                        aria-busy={query.isPlaceholderData || undefined}
                        className={cn(
                            "transition-opacity duration-(--duration-regular) ease-out motion-reduce:transition-none",
                            /**
                             * A flex column at every size, so an empty state (`flex-1`) centres in the room
                             * the frame has: the card's rest in fill mode, the held height of the rows it
                             * replaced below it. `relative` makes the frame the containing block of the
                             * list's `sr-only` cells: without it they resolve against `<main>`, sit far
                             * below the frame's clip and stretch `<main>` into a second scrollbar.
                             */
                            "relative flex flex-col",
                            /** Fill mode: the tiles scroll inside the card; "Load more" sits at the end of that scroll. */
                            fillFrameClass,
                            "custom-scrollbar fill-page:-me-2 fill-page:overflow-y-auto fill-page:pe-2",
                            query.isPlaceholderData && "opacity-60 delay-150",
                        )}
                    >
                        {query.isError ? (
                            <MediaErrorState onRetry={() => void query.refetch()} />
                        ) : query.isPending && rows.length === 0 ? (
                            <MediaGridSkeleton view={view} />
                        ) : (
                            gridOrList
                        )}
                    </StableHeight>

                    <FooterCount
                        visible={rows.length}
                        total={total}
                        locale={locale}
                        showKeys={view === "grid" && rows.length > 0}
                    />
                </div>
            </div>

            <BulkSelectionBar
                count={selectedIds.size}
                locale={locale}
                labels={{
                    selected: tBulkBar("selected", { count: formatNumber(selectedIds.size, locale) }),
                    cancel: tBulkBar("cancel"),
                    delete: tBulkBar("delete"),
                }}
                onCancel={handleBulkCancel}
                onDelete={() => setPendingBulkDelete(true)}
                extraActions={
                    <>
                        <MoveToFolderMenu
                            folders={overview?.folders ?? []}
                            currentFolderId={currentFolderId}
                            disabled={moveMutation.isPending}
                            onMove={(folder) => moveTo([...selectedIds], folder)}
                        />
                        <Button type="button" variant="outline" size="sm" onClick={handleBulkDownload}>
                            <Download aria-hidden="true" />
                            {tLibrary("bulk.download")}
                        </Button>
                    </>
                }
            />

            <OverlayTarget target={activeId}>
                {(_id, { open }) => (
                    <MediaDetailsModal
                        open={open}
                        row={activeRow}
                        locale={locale}
                        position={activeIndex >= 0 ? activeIndex + 1 : null}
                        total={total}
                        canPrev={canPrev}
                        canNext={canNext}
                        saving={updateMutation.isPending}
                        deleting={deleteMutation.isPending}
                        onClose={handleCloseModal}
                        onPrev={handlePrev}
                        onNext={handleNext}
                        onSave={handleModalSave}
                        onDelete={handleModalDelete}
                    />
                )}
            </OverlayTarget>

            <UploadDropzone
                open={uploadOpen}
                onClose={() => setUploadOpen(false)}
                onUploaded={() => undefined}
                folderId={currentFolderId}
            />

            <OverlayTarget target={pendingDeleteRow} identity={(row) => row.id}>
                {(row, { open }) => (
                    <DeleteOneDialog
                        row={row}
                        open={open}
                        pending={deleteMutation.isPending}
                        onCancel={() => setPendingDeleteRow(null)}
                        onConfirm={confirmDelete}
                    />
                )}
            </OverlayTarget>
            <DeleteBulkDialog
                count={selectedIds.size}
                inUse={selectedInUse}
                open={pendingBulkDelete}
                pending={bulkDeleteMutation.isPending}
                locale={locale}
                onCancel={() => setPendingBulkDelete(false)}
                onConfirm={confirmBulkDelete}
                t={tBulk}
            />
        </FillPage>
    );
}

/** The empty state's scope: an empty folder says how to fill it; an empty unused group is good news. */
function emptyScope(scope: MediaScope): "folder" | "unused" | null {
    if (scope.kind === "folder") return "folder";
    if (scope.kind === "group" && scope.group === "unused") return "unused";
    return null;
}

interface MoveToFolderMenuProps {
    folders: readonly MediaFolder[];
    currentFolderId: number | null;
    disabled: boolean;
    onMove: (folder: MediaFolder | null) => void;
}

/** «انتقال به پوشه»: every folder (subfolders indented) and «بدون پوشه». */
function MoveToFolderMenu({ folders, currentFolderId, disabled, onMove }: MoveToFolderMenuProps) {
    const t = useTranslations("Media.library");
    const tree = buildFolderTree(folders);
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                disabled={disabled}
                render={(props) => (
                    <Button {...props} type="button" variant="outline" size="sm">
                        <FolderInput aria-hidden="true" />
                        {t("bulk.move")}
                    </Button>
                )}
            />
            <DropdownMenuContent align="start" className="max-h-80 w-56 overflow-y-auto">
                {tree.length === 0 ? <p className="px-2 py-1.5 text-meta text-muted-foreground">{t("noFolders")}</p> : null}
                {tree.map((node) => (
                    <div key={node.folder.id}>
                        <DropdownMenuItem disabled={node.folder.id === currentFolderId} onClick={() => onMove(node.folder)}>
                            <Folder aria-hidden="true" />
                            <bdi className="truncate">{node.folder.name}</bdi>
                        </DropdownMenuItem>
                        {node.children.map((child) => (
                            <DropdownMenuItem
                                key={child.id}
                                className="ps-7"
                                disabled={child.id === currentFolderId}
                                onClick={() => onMove(child)}
                            >
                                <Folder aria-hidden="true" />
                                <bdi className="truncate">{child.name}</bdi>
                            </DropdownMenuItem>
                        ))}
                    </div>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => onMove(null)}>
                    <Inbox aria-hidden="true" />
                    {t("unfiled")}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

interface FooterCountProps {
    visible: number;
    total: number;
    locale: Locale;
    /** Show the grid's keyboard hint (arrows move, Enter opens). */
    showKeys: boolean;
}

function FooterCount({ visible, total, locale, showKeys }: FooterCountProps) {
    const t = useTranslations("Media");
    if (total === 0) return null;
    const text =
        visible >= total
            ? t("footerCount.total", { total: formatNumber(total, locale) })
            : t("footerCount.partial", { visible: formatNumber(visible, locale), total: formatNumber(total, locale) });
    return (
        <div className="flex items-center gap-3 text-meta text-muted-foreground">
            <p>{text}</p>
            {showKeys ? (
                <p className="ms-auto hidden items-center gap-1.5 md:flex">
                    <Kbd keys="Left" size="sm" />
                    <Kbd keys="Right" size="sm" />
                    {t("library.keysMove")}
                    <span aria-hidden="true" className="mx-1 h-3 w-px bg-border" />
                    <Kbd keys="Enter" size="sm" />
                    {t("library.keysOpen")}
                </p>
            ) : null}
        </div>
    );
}

interface DeleteOneDialogProps {
    row: AdminMedia;
    open: boolean;
    pending: boolean;
    onCancel: () => void;
    onConfirm: () => void;
}

/** How many usage rows the confirm lists before «و N مورد دیگر». */
const DELETE_USAGE_PREVIEW = 5;

/**
 * Delete confirm that warns with the file's usage: the records that will be left without it (the
 * same «کاربردها» query the sheet already ran, so it opens without a second request), or the calm
 * «جایی استفاده نشده» when nothing depends on it.
 */
function DeleteOneDialog({ row, open, pending, onCancel, onConfirm }: DeleteOneDialogProps) {
    const t = useTranslations("Media.deleteDialog");
    const tUsage = useTranslations("Media.usage");
    const locale = useLocale() as Locale;
    const references = useMediaReferences(row.id);
    const usages = references.data === undefined ? null : groupReferences(references.data);
    const shown = usages?.slice(0, DELETE_USAGE_PREVIEW) ?? [];
    const rest = usages === null ? 0 : usages.length - shown.length;
    const checking = usages === null && !references.isError;
    return (
        <AlertDialog open={open} onOpenChange={(next) => (!next ? onCancel() : undefined)}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("title")}</AlertDialogTitle>
                    <AlertDialogDescription>{deleteDescription(t, usages, locale, references.isError)}</AlertDialogDescription>
                </AlertDialogHeader>
                {shown.length > 0 ? (
                    <ul className="flex flex-col gap-1 rounded-md bg-inset px-3 py-2 text-ui">
                        {shown.map((usage) => (
                            <li key={usage.key} className="flex min-w-0 items-center gap-2">
                                <span className="shrink-0 text-meta text-muted-foreground">{tUsage(`kind.${usage.kind}`)}</span>
                                <bdi className="min-w-0 truncate">{usage.label ?? tUsage(`fallback.${usage.kind}`)}</bdi>
                            </li>
                        ))}
                        {rest > 0 ? (
                            <li className="text-meta text-muted-foreground">
                                {t("more", { count: formatNumber(rest, locale) })}
                            </li>
                        ) : null}
                    </ul>
                ) : null}
                <AlertDialogFooter>
                    <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
                        {t("cancel")}
                    </Button>
                    <Button type="button" variant="destructive" onClick={onConfirm} disabled={pending || checking}>
                        <Trash2 className="size-4" aria-hidden="true" />
                        {pending ? t("pending") : t("confirm")}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/** The confirm's sentence: still checking, unused, or used in N places (a failed check falls back to the plain warning). */
function deleteDescription(
    t: ReturnType<typeof useTranslations<"Media.deleteDialog">>,
    usages: readonly MediaUsage[] | null,
    locale: Locale,
    failed: boolean,
): string {
    if (failed) return t("description");
    if (usages === null) return t("loading");
    if (usages.length === 0) return t("unused");
    return t("used", { count: formatNumber(usages.length, locale) });
}

interface DeleteBulkDialogProps {
    count: number;
    /** How many of the selected files something in the shop uses. */
    inUse: number;
    open: boolean;
    pending: boolean;
    locale: Locale;
    onCancel: () => void;
    onConfirm: () => void;
    t: ReturnType<typeof useTranslations<"Media.bulkDeleteDialog">>;
}

function DeleteBulkDialog({ count, inUse, open, pending, locale, onCancel, onConfirm, t }: DeleteBulkDialogProps) {
    return (
        <AlertDialog open={open} onOpenChange={(next) => (!next ? onCancel() : undefined)}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("title", { count: formatNumber(count, locale) })}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {inUse > 0
                            ? t("inUse", { used: formatNumber(inUse, locale), count: formatNumber(count, locale) })
                            : t("description")}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
                        {t("cancel")}
                    </Button>
                    <Button type="button" variant="destructive" onClick={onConfirm} disabled={pending}>
                        <Trash2 className="size-4" aria-hidden="true" />
                        {pending ? t("pending") : t("confirm")}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/**
 * Trigger a browser download for the given URL with the supplied filename. Creates a hidden
 * `<a download>`, clicks it, then removes the node from the DOM. Works for both same-origin and
 * cross-origin URLs that allow `Content-Disposition` headers.
 */
function triggerDownload(url: string, filename: string) {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
}

interface LibraryViewControlsProps {
    view: MediaViewMode;
    onViewChange: (value: MediaViewMode) => void;
    bulkMode: boolean;
    onBulkModeChange: (value: boolean) => void;
}

/** The library's own end of the shared toolbar: bulk select and the grid / list switch. */
function LibraryViewControls({ view, onViewChange, bulkMode, onBulkModeChange }: LibraryViewControlsProps) {
    const t = useTranslations("Media");
    const tViewToggle = useTranslations("Media.viewToggle");
    return (
        <>
            <Button
                type="button"
                variant="outline"
                size="sm"
                className={cn(bulkMode && "bg-selected hover:bg-selected")}
                onClick={() => onBulkModeChange(!bulkMode)}
                aria-pressed={bulkMode}
                aria-label={bulkMode ? t("bulkToggleExit") : t("bulkToggle")}
                title={bulkMode ? t("bulkToggleExit") : t("bulkToggle")}
            >
                {bulkMode ? <X aria-hidden="true" /> : <CheckSquare aria-hidden="true" />}
                {/** Icon-only until there is room, so the toolbar stays one row beside the rail. */}
                <span className="hidden 2xl:inline">{bulkMode ? t("bulkToggleExit") : t("bulkToggle")}</span>
            </Button>

            <SegmentedControl size="sm" aria-label={tViewToggle("label")} value={view} onValueChange={onViewChange}>
                <SegmentedControlItem value="grid" aria-label={tViewToggle("grid")} className="aspect-square px-0">
                    <LayoutGrid aria-hidden="true" />
                </SegmentedControlItem>
                <SegmentedControlItem value="list" aria-label={tViewToggle("list")} className="aspect-square px-0">
                    <List aria-hidden="true" />
                </SegmentedControlItem>
            </SegmentedControl>
        </>
    );
}

/** Retry-able error state for a failed listing fetch. Uses the shared `Common` copy. */
function MediaErrorState({ onRetry }: { onRetry: () => void }) {
    const tCommon = useTranslations("Common");
    return (
        <EmptyState
            description={tCommon("errorLoading")}
            action={
                <Button type="button" size="sm" onClick={onRetry}>
                    {tCommon("retry")}
                </Button>
            }
            className="min-h-60 flex-1"
        />
    );
}
