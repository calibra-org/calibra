import { Skeleton } from "../ui/feedback";

/**
 * The hairline product grid every listing cell sits in: 2 columns on phones, 3 from `md`, 4 from
 * `xl`. Cells draw their end + bottom hairlines; the wrapper clips the outermost end line so the
 * grid has no ragged edge in either direction.
 */
export const GRID_CLASSES =
    "-me-px grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 [&>*]:border-e [&>*]:border-b [&>*]:border-divider";

/**
 * The results grid per card style (Composer `card_style`): `standard` is {@link GRID_CLASSES};
 * `dense` fits one more column at every width; `list` is one row per line on phones and the
 * standard grid from `lg`.
 */
export const GRID_STYLE_CLASSES = {
    standard: GRID_CLASSES,
    dense: "-me-px grid grid-cols-3 md:grid-cols-4 xl:grid-cols-6 [&>*]:border-e [&>*]:border-b [&>*]:border-divider",
    list: "-me-px grid grid-cols-1 lg:grid-cols-3 xl:grid-cols-4 [&>*]:border-e [&>*]:border-b [&>*]:border-divider",
} as const;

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
