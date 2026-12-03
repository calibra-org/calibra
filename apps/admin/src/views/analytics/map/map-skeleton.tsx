import { Skeleton } from "#/components/ui/skeleton";

/**
 * Same frame as the loaded map report (three KPI cards over one 560px map card), so swapping in
 * the real content shifts nothing. The map's code-split placeholder and the analytics body
 * skeleton both render it.
 */
export function RegionalMapPlaceholder() {
    return (
        <div aria-busy="true" className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Skeleton className="h-[4.5rem]" />
                <Skeleton className="h-[4.5rem]" />
                <Skeleton className="h-[4.5rem]" />
            </div>
            <Skeleton className="h-[560px] rounded-lg" />
        </div>
    );
}
