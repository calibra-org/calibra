import { cn } from "#/templates/bazaar/lib/cn";

import { RATES_HINT, countTokens } from "../cart/count-hint";
import { CountHintMark } from "../cart/count-hint-mark";
import { AmountSkeleton } from "../cart/skeleton-parts";
import { Skeleton, SkeletonText } from "../ui/feedback";

/** Two methods until this browser has seen how many its province has. */
const USUAL_RATES = 2;

const RATE_SHOWN = [
    "group-data-[rates~=r1]/rates:flex",
    "group-data-[rates~=r2]/rates:flex",
    "group-data-[rates~=r3]/rates:flex",
    "group-data-[rates~=r4]/rates:flex",
] as const;

/**
 * The delivery methods while they load, in the cards' own geometry (`ShippingOptions`: the radio, the
 * carrier's tile, the title, the promise under it, the price). As many cards as this province had
 * last time. Used by checkout's skeleton and by the page itself while it asks for the rates.
 */
export function RatesSkeleton() {
    return (
        <div
            aria-busy="true"
            className="group/rates grid gap-2"
            data-rates={countTokens(RATES_HINT, USUAL_RATES)}
            suppressHydrationWarning
        >
            <CountHintMark hint={RATES_HINT} />
            {RATE_SHOWN.map((shown) => (
                <div
                    key={shown}
                    aria-hidden="true"
                    className={cn("hidden min-h-18 items-start gap-3 rounded-tile border border-border p-3", shown)}
                >
                    <span className="size-5 shrink-0 rounded-full border-2 border-border" />
                    <Skeleton className="size-11 shrink-0 rounded-card" />
                    <span className="min-w-0 flex-1">
                        <SkeletonText className="text-body" widths={["w-32"]} />
                        <SkeletonText className="mt-1 text-body-sm sm:hidden" lines={2} widths={["w-36", "w-10"]} />
                        <SkeletonText className="mt-1 hidden text-body-sm sm:block" widths={["w-40"]} />
                    </span>
                    <AmountSkeleton size="sm" className="w-16" />
                </div>
            ))}
        </div>
    );
}
