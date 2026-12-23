"use client";

import { useEffect, useRef } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { usePurchase } from "./purchase";
import { AxisRow, VARIANT_AXES } from "./variant-axis";

/**
 * The variant choosers, one row per axis in the shop's order. Colour axes (`color_swatch` with a
 * hex) are swatch circles, everything else (storage, size…) are pills. A term that does not go with
 * the other choices looks set aside but stays tappable: choosing it drops the choice in its way and
 * rings that axis. Only a term sold out in every combination is struck through and disabled. The
 * legend reads "Colour: Blue". A CTA tap with a choice missing scrolls here and rings the first open axis until
 * it is chosen.
 */
export function VariantPicker({ className }: { className?: string }) {
    const { axes, selection, choose, allowed, buyable, reopened, nudge, firstMissing } = usePurchase();
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (nudge === 0) return;
        ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, [nudge]);

    if (axes.length === 0) return null;
    return (
        <div ref={ref} className={cn(VARIANT_AXES, "scroll-mt-32", className)} data-testid="variant-picker">
            {axes.map((axis) => (
                <AxisRow
                    key={axis.attribute_id}
                    axis={axis}
                    chosen={selection[axis.attribute_id]}
                    allowed={allowed(axis)}
                    buyable={buyable(axis)}
                    onChoose={(termId) => choose(axis.attribute_id, termId)}
                    highlight={reopened === axis.attribute_id || (nudge > 0 && firstMissing?.attribute_id === axis.attribute_id)}
                />
            ))}
        </div>
    );
}
