"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { Button } from "#/components/ui/button";
import { formatNumber } from "#/lib/format";
import type { AdminMedia } from "#/lib/types";

import { MediaEmpty, type MediaEmptyActions } from "./media-empty";
import { MediaTile } from "./media-tile";

interface MediaGridProps extends MediaEmptyActions {
    rows: readonly AdminMedia[];
    selectedIds: ReadonlySet<number>;
    activeId: number | null;
    bulkMode: boolean;
    locale: Locale;
    isLoading: boolean;
    isFiltering: boolean;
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
    locale,
    isLoading,
    isFiltering,
    canLoadMore,
    isLoadingMore,
    onTileOpen,
    onTileToggle,
    onLoadMore,
    onUpload,
    onClearFilters,
}: MediaGridProps) {
    const t = useTranslations("Media");

    if (rows.length === 0 && !isLoading) {
        return <MediaEmpty isFiltering={isFiltering} onUpload={onUpload} onClearFilters={onClearFilters} />;
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {rows.map((row) => (
                    <MediaTile
                        key={row.id}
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

            {isLoading && rows.length === 0 && (
                <p className="text-muted-foreground text-meta">
                    {/** placeholder to keep tabular layout stable while the first page loads */}
                    {t("loadMoreLoading")} · {formatNumber(0, locale)}
                </p>
            )}
        </div>
    );
}
