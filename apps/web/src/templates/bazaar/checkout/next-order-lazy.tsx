"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "../ui/feedback";

/**
 * The rail's place while its code loads: the header, the reserved source line and the cards, at the
 * rail's own size, so the footer does not move when the rail lands (§6.8 rule 6). Painting the public
 * rail itself on the server would put the product cards' client code on both result pages' first load.
 */
function NextOrderPlaceholder() {
    return (
        <div aria-hidden="true" className="flex flex-col gap-3">
            <div className="flex min-h-10 items-center justify-between gap-3">
                <Skeleton shape="line" className="h-4 w-36" />
                <Skeleton shape="line" className="h-3 w-14" />
            </div>
            <div className="flex gap-2 overflow-hidden">
                {Array.from({ length: 8 }, (_, i) => (
                    <div key={i} className="flex w-38 shrink-0 flex-col gap-2 rounded-card bg-surface p-2 lg:w-42">
                        <Skeleton className="aspect-square w-full" />
                        <Skeleton shape="line" className="w-full" />
                        <Skeleton shape="line" className="w-2/3" />
                        <Skeleton shape="line" className="mt-2 ms-auto h-4 w-1/2" />
                    </div>
                ))}
            </div>
        </div>
    );
}

/**
 * "For your next order" loaded after the order confirmation paints (W13): it sits below the result box
 * and its rail and recommendation code would otherwise ride both result pages' first load.
 */
export const NextOrderRailLazy = dynamic(() => import("./next-order").then((module) => module.NextOrderRail), {
    ssr: false,
    loading: NextOrderPlaceholder,
});
