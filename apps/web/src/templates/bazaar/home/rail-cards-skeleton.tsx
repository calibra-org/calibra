"use client";

import { cn } from "#/templates/bazaar/lib/cn";

import { RAIL_ITEM } from "../product/card-frame";
import { ProductCardSkeleton } from "../product/skeletons";

import type { CardShape } from "./shapes";

/**
 * A rail's row of card placeholders (`Rail` of compact cards), each with the rows its product
 * carries. A client component only for the page's weight: the server payload then holds these few
 * flags instead of every placeholder's elements, once per rail.
 */
export function RailCardsSkeleton({
    cards,
    className,
    cardClassName,
}: {
    cards: readonly CardShape[];
    className?: string;
    cardClassName?: string;
}) {
    return (
        <div aria-hidden="true" className={cn("flex gap-2 overflow-hidden", className)}>
            {cards.map((card, index) => (
                <div key={index} className={cn("shrink-0", RAIL_ITEM)}>
                    <ProductCardSkeleton
                        variant="compact"
                        countdown={card.countdown}
                        sold={card.sold}
                        className={cardClassName}
                    />
                </div>
            ))}
        </div>
    );
}
