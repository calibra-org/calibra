import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { Skeleton } from "../ui/feedback";

import { MONEY_ROW, MONEY_ROWS, MONEY_TOTAL } from "./frame";

/** The `Amount` sizes: a number in the price scale with the currency in caption size after it. */
const AMOUNT_SIZE = { sm: "text-price-sm", md: "text-price", lg: "text-price-lg" } as const;

/** An `Amount` that is still loading, on the same baseline and in the same line box. Server-safe. */
export function AmountSkeleton({
    size,
    className = "w-24",
}: {
    size?: keyof typeof AMOUNT_SIZE;
    /** The bar's width. */
    className?: string;
}) {
    return (
        <span
            aria-hidden="true"
            className={cn("relative inline-flex items-baseline gap-1 font-bold", size && AMOUNT_SIZE[size], className)}
        >
            <span>{"\u00a0"}</span>
            <span className="text-caption font-medium">{"\u00a0"}</span>
            <Skeleton shape="line" className="absolute inset-x-0 top-1/2 h-[0.8em] -translate-y-1/2" />
        </span>
    );
}

/**
 * `SummaryRows` that are still loading: the usual three rows (items, shipping, payable) with their
 * known words; only the amounts and the unit count are placeholders.
 */
export function SummaryRowsSkeleton({
    itemsLabel,
    shippingLabel,
    shippingNote,
    totalLabel,
}: {
    itemsLabel: ReactNode;
    shippingLabel: ReactNode;
    shippingNote: ReactNode;
    totalLabel: ReactNode;
}) {
    return (
        <dl className={MONEY_ROWS}>
            <div className={MONEY_ROW}>
                <dt className="text-muted-foreground">{itemsLabel}</dt>
                <dd>
                    <AmountSkeleton size="sm" />
                </dd>
            </div>
            <div className={MONEY_ROW}>
                <dt className="text-muted-foreground">{shippingLabel}</dt>
                <dd>
                    <span className="text-body-sm text-muted-foreground">{shippingNote}</span>
                </dd>
            </div>
            <div className={cn(MONEY_ROW, MONEY_TOTAL)}>
                <dt className="font-bold text-foreground">{totalLabel}</dt>
                <dd>
                    <AmountSkeleton size="lg" className="w-32" />
                </dd>
            </div>
        </dl>
    );
}
