"use client";

import type { ReactNode } from "react";

import type { RecWidget } from "#/lib/recs/measure";
import { useRecsMeasure } from "#/lib/recs/use-measure";

/**
 * Measurement around a PUBLIC recommendation rail that the server renders (the product page's
 * similar / also viewed / goes with, the cart's complements): the same for every shopper, so it
 * reports source `public` (or `fallback`) with the variant `none` and never touches the experiment.
 * The rail inside marks its cards with `data-rec-id` (`markRecs`).
 */
export function RecsMeasure({
    widget,
    fallback = false,
    ids,
    children,
}: {
    widget: RecWidget;
    /** The rail shows its fallback list (e.g. W1's same-category list), not its own. */
    fallback?: boolean;
    ids: readonly number[];
    children: ReactNode;
}) {
    const { ref, onClickCapture } = useRecsMeasure({ widget, source: fallback ? "fallback" : "public", variant: "none", ids });
    return (
        <div ref={ref} onClickCapture={onClickCapture}>
            {children}
        </div>
    );
}
