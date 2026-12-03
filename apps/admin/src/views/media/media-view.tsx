"use client";

import { FillPage, fillFrameClass, fillGrowClass, OverlayTarget, StableHeight } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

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
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { Download, Trash2, Upload } from "#/icons";
import { formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { MediaDetailsModal } from "./media-details-modal";
import { MediaGrid } from "./media-grid";
import { MediaList } from "./media-list";
import { MediaToolbar } from "./media-toolbar";
import {
    useBulkDeleteMedia,
    useDeleteMedia,
    useMedia,
    useMediaInfiniteList,
    useMediaMonths,
    useMediaReferences,
    useUpdateMedia,
} from "./queries";
import { groupReferences, type MediaUsage } from "./references";
import { buildMonthOptions, classifyMediaType, type MediaTypeFilter, type MediaViewMode } from "./types";
import { UploadDropzone } from "./upload-dropzone";

interface MediaViewProps {
    /**
     * Numeric id forwarded from the `/media/{id}` deep-link page. When present the workbench mounts
     * with the details modal pre-opened over the matching row; the row is resolved client-side
     * (`useMedia`) so the link stays shareable even when the row isn't on the first list page.
     */
    openId?: number;
}

const SEARCH_DEBOUNCE_MS = 250;

/**
 * Top-level client orchestrator for the `/media` workbench. Owns the filter state, the bulk-mode
 * toggle, the selection set, the modal pointer (`activeId`), the prev/next traversal, the
 * upload-dialog visibility, and the two delete-confirm dialogs.
 *
 * URL state is intentionally narrow: only `?view=grid|list` survives reloads (matches the brief).
 * Filters live in local state so they don't pollute the URL — the workbench is a single-page
 * tool, not a deep-linkable filter set.
 */
export function MediaView({ openId }: MediaViewProps) {
    const t = useTranslations("Media");
    const tBulkBar = useTranslations("Media.bulk");
    const tBulk = useTranslations("Media.bulkDeleteDialog");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const searchParams = useSearchParams();

    const initialView: MediaViewMode = searchParams.get("view") === "list" ? "list" : "grid";
    const [view, setView] = useState<MediaViewMode>(initialView);
    const [bulkMode, setBulkMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
    const [activeId, setActiveId] = useState<number | null>(openId ?? null);
    const [uploadOpen, setUploadOpen] = useState(false);
    const [pendingDeleteRow, setPendingDeleteRow] = useState<AdminMedia | null>(null);
    const [pendingBulkDelete, setPendingBulkDelete] = useState(false);

    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [type, setType] = useState<MediaTypeFilter>("all");
    const [month, setMonth] = useState("");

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
        month,
    });

    const monthsQuery = useMediaMonths();
    const rows = query.items;
    const months = useMemo(() => buildMonthOptions(rows, monthsQuery.data ?? []), [rows, monthsQuery.data]);

    const total = query.total;
    const canLoadMore = query.hasNextPage;
    const isLoadingMore = query.isFetchingNextPage;

    /**
     * Sync `?view=` to the URL. Use `router.replace` so the back button keeps its normal meaning
     * (return to wherever the operator came from, not cycle through view toggles).
     */
    const updateViewUrl = useCallback(
        (next: MediaViewMode) => {
            const params = new URLSearchParams(searchParams.toString());
            if (next === "grid") params.delete("view");
            else params.set("view", next);
            const queryString = params.toString();
            const pathname = window.location.pathname;
            router.replace((queryString.length > 0 ? `${pathname}?${queryString}` : pathname) as never);
        },
        [router, searchParams],
    );

    const handleViewChange = useCallback(
        (next: MediaViewMode) => {
            setView(next);
            updateViewUrl(next);
        },
        [updateViewUrl],
    );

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
            if (allSelected) {
                const next = new Set(current);
                for (const row of rows) next.delete(row.id);
                return next;
            }
            const next = new Set(current);
            for (const row of rows) next.add(row.id);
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

    /** Counts that drive the header subtitle. Image / file split is derived from the cached rows. */
    const stats = useMemo(() => {
        const images = rows.filter((row) => classifyMediaType(row.mime) === "image").length;
        return {
            total,
            images,
            files: total - images,
        };
    }, [rows, total]);

    const isFiltering = debouncedSearch.length > 0 || type !== "all" || month.length > 0;

    const gridOrList =
        view === "grid" ? (
            <MediaGrid
                rows={rows}
                selectedIds={selectedIds}
                activeId={activeId}
                bulkMode={bulkMode}
                locale={locale}
                isLoading={query.isPending}
                isFiltering={isFiltering}
                canLoadMore={canLoadMore}
                isLoadingMore={isLoadingMore}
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
                isFiltering={isFiltering}
                canLoadMore={canLoadMore}
                isLoadingMore={isLoadingMore}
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
                subtitle={t("subtitleStats", {
                    total: formatNumber(stats.total, locale),
                    images: formatNumber(stats.images, locale),
                    files: formatNumber(stats.files, locale),
                })}
                primaryAction={
                    <Button variant="primary" size="sm" type="button" onClick={() => setUploadOpen(true)}>
                        <Upload aria-hidden="true" />
                        {t("addButton")}
                    </Button>
                }
            />

            <div className={cn("flex flex-col gap-3 rounded-lg border border-border bg-card p-3", fillGrowClass)}>
                <MediaToolbar
                    search={search}
                    onSearchChange={setSearch}
                    type={type}
                    onTypeChange={setType}
                    month={month}
                    onMonthChange={setMonth}
                    months={months}
                    view={view}
                    onViewChange={handleViewChange}
                    bulkMode={bulkMode}
                    onBulkModeChange={handleBulkModeChange}
                    locale={locale}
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

                <FooterCount visible={rows.length} total={total} locale={locale} />
            </div>

            <BulkSelectionBar
                count={selectedIds.size}
                locale={locale}
                labels={{
                    selected: tBulkBar("selected", { count: selectedIds.size }),
                    cancel: tBulkBar("cancel"),
                    delete: tBulkBar("delete"),
                }}
                onCancel={handleBulkCancel}
                onDelete={() => setPendingBulkDelete(true)}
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

            <UploadDropzone open={uploadOpen} onClose={() => setUploadOpen(false)} onUploaded={() => undefined} />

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

interface FooterCountProps {
    visible: number;
    total: number;
    locale: Locale;
}

function FooterCount({ visible, total, locale }: FooterCountProps) {
    const t = useTranslations("Media");
    if (total === 0) return null;
    if (visible >= total) {
        return (
            <p className="text-muted-foreground text-meta">{t("footerCount.total", { total: formatNumber(total, locale) })}</p>
        );
    }
    return (
        <p className="text-muted-foreground text-meta">
            {t("footerCount.partial", { visible: formatNumber(visible, locale), total: formatNumber(total, locale) })}
        </p>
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
    open: boolean;
    pending: boolean;
    locale: Locale;
    onCancel: () => void;
    onConfirm: () => void;
    t: ReturnType<typeof useTranslations<"Media.bulkDeleteDialog">>;
}

function DeleteBulkDialog({ count, open, pending, locale, onCancel, onConfirm, t }: DeleteBulkDialogProps) {
    return (
        <AlertDialog open={open} onOpenChange={(next) => (!next ? onCancel() : undefined)}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("title", { count: formatNumber(count, locale) })}</AlertDialogTitle>
                    <AlertDialogDescription>{t("description")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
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

/**
 * First-paint placeholder for the workbench grid/list. Mirrors the tile grid (or the list rows)
 * so the layout doesn't reflow when the live data lands. Shown only on the very first load, before
 * any rows are cached; refetches (filter change, load-more) keep the prior rows visible instead.
 */
function MediaGridSkeleton({ view }: { view: MediaViewMode }) {
    if (view === "list") {
        return (
            <div className="flex flex-col gap-2">
                {Array.from({ length: 8 }, (_, i) => (
                    // oxlint-disable-next-line react/no-array-index-key -- fixed-length skeleton placeholder
                    <Skeleton key={i} className="h-14 rounded-lg" />
                ))}
            </div>
        );
    }
    return (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {Array.from({ length: 18 }, (_, i) => (
                // oxlint-disable-next-line react/no-array-index-key -- fixed-length skeleton placeholder
                <Skeleton key={i} className="aspect-square rounded-lg" />
            ))}
        </div>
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
            className="min-h-60"
        />
    );
}

/* Suppress unused-import warnings when the icons are only consumed inside dialogs/buttons. */
void Download;
