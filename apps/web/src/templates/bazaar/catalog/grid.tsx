import { ProductCardSkeleton } from "../product/skeletons";

import type { CardStyle } from "./design-settings";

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
} as const satisfies Record<CardStyle, string>;

/** What the rows of a result list are known to carry (the tallest card of a row sets its height). */
export interface ResultCardRows {
    rating?: boolean;
    countdown?: boolean;
    sold?: boolean;
}

/**
 * One result that is still loading, in the merchant's card style: the same variants on the same
 * frames as the real cell. Most products carry a rating, so its row is on unless told otherwise.
 */
export function ResultCardSkeleton({
    style = "standard",
    rating = true,
    countdown = false,
    sold = false,
}: { style?: CardStyle } & ResultCardRows) {
    if (style === "dense") {
        return <ProductCardSkeleton variant="compact" countdown={countdown} sold={sold} className="h-full rounded-none" />;
    }
    const cell = <ProductCardSkeleton variant="grid" rating={rating} countdown={countdown} sold={sold} className="h-full" />;
    if (style === "list") {
        return (
            <>
                <ProductCardSkeleton variant="row" rating={rating} className="px-3 lg:hidden" />
                <div className="h-full max-lg:hidden">{cell}</div>
            </>
        );
    }
    return cell;
}
