import { Skeleton } from "../ui/feedback";

/**
 * The hairline product grid every listing cell sits in: 2 columns on phones, 3 from `md`, 4 from
 * `xl`. Cells draw their end + bottom hairlines; the wrapper clips the outermost end line so the
 * grid has no ragged edge in either direction.
 */
export const GRID_CLASSES =
    "-me-px grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 [&>*]:border-e [&>*]:border-b [&>*]:border-divider";

/** One skeleton cell with the exact geometry of a grid card (no shift when the real card lands). */
export function GridCardSkeleton() {
    return (
        <div aria-hidden="true" className="flex flex-col gap-2 bg-surface p-3 lg:p-4">
            <span className="h-5" />
            <Skeleton className="aspect-square w-full" />
            <Skeleton shape="line" className="mt-1 w-11/12" />
            <Skeleton shape="line" className="w-2/3" />
            <span className="h-6 lg:h-10" />
            <Skeleton shape="line" className="ms-auto h-4 w-1/2" />
        </div>
    );
}
