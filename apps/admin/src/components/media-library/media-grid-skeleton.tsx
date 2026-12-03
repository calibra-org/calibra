import { Skeleton } from "#/components/ui/skeleton";
import { cn } from "#/lib/utils";

import { MEDIA_GRID_COLUMNS } from "./media-grid";

interface MediaGridSkeletonProps {
    view: "grid" | "list";
    /** Column classes, matching the grid it stands in for. */
    columnsClassName?: string;
    /** How many tiles; the library fills three rows of six. */
    count?: number;
}

/**
 * First-paint placeholder for the media grid / list. Mirrors the tile grid (or the list rows) so the
 * layout doesn't reflow when the live data lands. Shown only on the very first load, before any rows
 * are cached; refetches (filter change, load-more) keep the prior rows visible instead.
 */
export function MediaGridSkeleton({ view, columnsClassName = MEDIA_GRID_COLUMNS, count = 18 }: MediaGridSkeletonProps) {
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
        <div className={cn("grid gap-3", columnsClassName)}>
            {Array.from({ length: count }, (_, i) => (
                // oxlint-disable-next-line react/no-array-index-key -- fixed-length skeleton placeholder
                <Skeleton key={i} className="aspect-square rounded-lg" />
            ))}
        </div>
    );
}
