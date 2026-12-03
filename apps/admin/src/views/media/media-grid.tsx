"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type DragEvent, type KeyboardEvent, useCallback, useRef } from "react";

import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Folder, Search } from "#/icons";
import type { AdminMedia } from "#/lib/types";

import { dragIds, gridStep, MEDIA_DRAG_TYPE } from "./library-model";
import { MediaTile } from "./media-tile";

interface MediaGridProps {
    rows: readonly AdminMedia[];
    selectedIds: ReadonlySet<number>;
    activeId: number | null;
    bulkMode: boolean;
    locale: Locale;
    isLoading: boolean;
    isFiltering: boolean;
    /** The rail shows one folder: its empty state says how to fill it. */
    inFolder?: boolean;
    canLoadMore: boolean;
    isLoadingMore: boolean;
    onTileOpen: (row: AdminMedia) => void;
    onTileToggle: (id: number) => void;
    onLoadMore: () => void;
}

/**
 * Grid view. Renders the responsive grid of tiles, plus the "Load more" button when more pages
 * are available. Empty state cases (no data at all vs. filtered to nothing) are surfaced inline
 * because the surrounding card already provides the padding.
 */
export function MediaGrid({
    rows,
    selectedIds,
    activeId,
    bulkMode,
    isLoading,
    isFiltering,
    inFolder = false,
    canLoadMore,
    isLoadingMore,
    onTileOpen,
    onTileToggle,
    onLoadMore,
}: MediaGridProps) {
    const t = useTranslations("Media");
    const tEmpty = useTranslations("Media.emptyList");
    const rtl = useLocale() === "fa";
    const gridRef = useRef<HTMLDivElement>(null);

    /**
     * Arrow keys move focus between tiles (←/→ in reading order, ↑/↓ by a row, Home/End); Enter or
     * Space opens (or, in bulk mode, selects) the focused tile, as a button does.
     */
    const onKeyDown = useCallback(
        (event: KeyboardEvent<HTMLDivElement>) => {
            const target = event.target as HTMLElement;
            const index = Number(target.dataset.tileIndex);
            if (!Number.isInteger(index) || event.altKey || event.ctrlKey || event.metaKey) return;
            const grid = gridRef.current;
            if (grid === null) return;
            const tiles = Array.from(grid.querySelectorAll<HTMLElement>("[data-tile-index]"));
            const top = tiles[0]?.getBoundingClientRect().top ?? 0;
            const columns = Math.max(1, tiles.filter((tile) => Math.abs(tile.getBoundingClientRect().top - top) < 2).length);
            const next = gridStep(event.key, index, columns, tiles.length, rtl);
            if (next === null) return;
            event.preventDefault();
            tiles[next]?.focus();
            tiles[next]?.scrollIntoView({ block: "nearest" });
        },
        [rtl],
    );

    /** Dragging a tile carries it (or the whole selection it belongs to) to a folder in the rail. */
    const onTileDragStart = useCallback(
        (row: AdminMedia, event: DragEvent<HTMLElement>) => {
            const ids = dragIds(row.id, selectedIds);
            event.dataTransfer.setData(MEDIA_DRAG_TYPE, ids.join(","));
            event.dataTransfer.setData("text/plain", row.url);
            event.dataTransfer.effectAllowed = "move";
        },
        [selectedIds],
    );

    if (rows.length === 0 && !isLoading) {
        const key = emptyKey(isFiltering, inFolder);
        return (
            <EmptyState
                icon={key === "folder" ? Folder : Search}
                title={tEmpty(`${key}.title` as Parameters<typeof tEmpty>[0])}
                description={tEmpty(`${key}.description` as Parameters<typeof tEmpty>[0])}
                className="min-h-60"
            />
        );
    }

    return (
        <div className="flex flex-col gap-4">
            {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- keyboard roving between the tile buttons inside */}
            <div
                ref={gridRef}
                onKeyDown={onKeyDown}
                className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
            >
                {rows.map((row, index) => (
                    <MediaTile
                        key={row.id}
                        index={index}
                        onDragStart={onTileDragStart}
                        row={row}
                        selected={selectedIds.has(row.id)}
                        isActive={activeId === row.id}
                        bulkMode={bulkMode}
                        onOpen={onTileOpen}
                        onToggle={onTileToggle}
                    />
                ))}
            </div>

            {canLoadMore && (
                <div className="flex justify-center">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onLoadMore}
                        disabled={isLoadingMore}
                        className="h-9 px-6"
                    >
                        {isLoadingMore ? t("loadMoreLoading") : t("loadMore")}
                    </Button>
                </div>
            )}
        </div>
    );
}

/** Which empty state: a filter that matched nothing, an empty folder, or an empty library. */
function emptyKey(isFiltering: boolean, inFolder: boolean): "noResults" | "folder" | "empty" {
    if (isFiltering) return "noResults";
    if (inFolder) return "folder";
    return "empty";
}
