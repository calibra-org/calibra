import { useTranslations } from "next-intl";

import { cn } from "#/templates/bazaar/lib/cn";

import { Skeleton } from "../ui/feedback";
import { Container } from "../ui/layout";

import { HERO_SLIDE_CLASS } from "./hero-geometry";

/**
 * Home skeletons with the final sections' geometry (same ratios, widths and gaps), so streamed
 * sections replace them without moving anything else on the page.
 */

/** A section heading row placeholder (title + "see all"). */
function HeaderSkeleton() {
    return (
        <div className="flex min-h-10 items-center justify-between gap-3">
            <Skeleton shape="line" className="h-4 w-36" />
            <Skeleton shape="line" className="h-3 w-14" />
        </div>
    );
}

/** A compact product rail placeholder (`ProductRail`). */
export function RailSkeleton({ className }: { className?: string }) {
    return (
        <div className={cn("flex flex-col gap-3", className)}>
            <HeaderSkeleton />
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

/** The category blocks (offer grids, banners, category tiles, ranked list) while they stream. */
export function CategoryBlocksSkeleton() {
    const t = useTranslations("bazaar.common");
    return (
        <output aria-busy="true" className="flex flex-col gap-5 lg:gap-8">
            <span className="sr-only">{t("loading")}</span>
            <div className="flex gap-2 overflow-hidden">
                {Array.from({ length: 4 }, (_, i) => (
                    <div
                        key={i}
                        className="flex w-72 shrink-0 flex-col gap-3 rounded-banner border border-divider p-3 lg:w-[calc((100%-1.5rem)/4)]"
                    >
                        <Skeleton shape="line" className="h-4 w-2/3" />
                        <Skeleton className="aspect-square w-full rounded-tile" />
                        <Skeleton className="h-8 w-full rounded-control" />
                    </div>
                ))}
            </div>
            <div className="grid grid-cols-2 gap-2 lg:gap-4">
                <Skeleton className="aspect-[16/10] rounded-banner sm:aspect-[2.4/1] lg:aspect-[3/1]" />
                <Skeleton className="aspect-[16/10] rounded-banner sm:aspect-[2.4/1] lg:aspect-[3/1]" />
            </div>
            <div className="flex flex-col gap-3">
                <HeaderSkeleton />
                <div className="grid grid-cols-4 gap-x-2 gap-y-4 md:grid-cols-6 lg:grid-cols-8">
                    {Array.from({ length: 8 }, (_, i) => (
                        <div key={i} className="flex flex-col items-center gap-2">
                            <Skeleton shape="circle" className="aspect-square w-full max-w-24 lg:max-w-28" />
                            <Skeleton shape="line" className="w-3/4" />
                        </div>
                    ))}
                </div>
            </div>
            <RailSkeleton />
        </output>
    );
}

/** The lower rails while they stream. */
export function RailsSkeleton() {
    return (
        <div aria-hidden="true" className="flex flex-col gap-5 lg:gap-8">
            <RailSkeleton />
            <RailSkeleton />
        </div>
    );
}

/** The whole home before the first byte of data (route `loading.tsx`): hero, strip, shortcuts, deals. */
export function HomeSkeleton() {
    const t = useTranslations("bazaar.common");
    return (
        <Container className="flex flex-col gap-5 py-3 lg:gap-8 lg:py-6">
            <output aria-busy="true" className="flex flex-col gap-5 lg:gap-8">
                <span className="sr-only">{t("loading")}</span>
                <Skeleton className={cn("w-full rounded-banner", HERO_SLIDE_CLASS)} />
                <Skeleton className="h-11 w-full rounded-pill lg:h-12" />
                <div className="-mx-4 flex gap-1 overflow-hidden px-4 md:mx-0 md:grid md:grid-cols-8 md:px-0">
                    {Array.from({ length: 8 }, (_, i) => (
                        <div key={i} className="flex w-[4.75rem] shrink-0 flex-col items-center gap-1.5 px-1 py-1.5 md:w-auto">
                            <Skeleton shape="circle" className="size-13 lg:size-15" />
                            <Skeleton shape="line" className="w-12" />
                        </div>
                    ))}
                </div>
                <Skeleton className="-mx-4 h-[19rem] rounded-none lg:mx-0 lg:rounded-banner" />
            </output>
            <CategoryBlocksSkeleton />
        </Container>
    );
}
