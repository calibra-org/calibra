import { useTranslations } from "next-intl";

import { cn } from "#/templates/bazaar/lib/cn";

import { Skeleton } from "../ui/feedback";
import { Container } from "../ui/layout";

import { GRID_CLASSES, GridCardSkeleton } from "./grid";

/**
 * The listing's loading state, drawn on the final layout's geometry (title, the phone chip bar, the
 * desktop sidebar + sort row, the hairline grid) so nothing jumps when the page streams in.
 */
export function ListingSkeleton({ withCrumbs = true }: { withCrumbs?: boolean }) {
    const t = useTranslations("bazaar.common");
    return (
        <Container className="flex flex-col gap-3 py-3 lg:gap-4 lg:py-5">
            <div aria-busy="true" className="contents">
                <output className="sr-only">{t("loading")}</output>
                {withCrumbs ? <Skeleton shape="line" className="h-3.5 w-44" /> : null}
                <div className="flex flex-col gap-2 py-0.5">
                    <Skeleton shape="line" className="h-6 w-48 lg:h-7" />
                    <Skeleton shape="line" className="h-3 w-20 lg:hidden" />
                </div>
                <div className="-mx-4 flex gap-2 overflow-hidden border-b border-divider px-4 py-2 lg:hidden">
                    {["w-24", "w-20", "w-18", "w-20", "w-22"].map((width, i) => (
                        <Skeleton key={i} className={cn("h-8 shrink-0 rounded-pill", width)} />
                    ))}
                </div>
                <div className="lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[18rem_minmax(0,1fr)]">
                    <div className="hidden flex-col gap-4 rounded-banner border border-divider p-4 lg:flex">
                        <Skeleton shape="line" className="h-5 w-24" />
                        {Array.from({ length: 6 }, (_, i) => (
                            <Skeleton key={i} shape="line" className={cn("h-4", i % 2 ? "w-3/4" : "w-5/6")} />
                        ))}
                    </div>
                    <div className="flex min-w-0 flex-col gap-3">
                        <div className="hidden h-12 items-center gap-4 border-b border-divider lg:flex">
                            {Array.from({ length: 6 }, (_, i) => (
                                <Skeleton key={i} shape="line" className="h-3.5 w-16" />
                            ))}
                        </div>
                        <div className="overflow-hidden">
                            <div className={GRID_CLASSES}>
                                {Array.from({ length: 8 }, (_, i) => (
                                    <GridCardSkeleton key={i} />
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </Container>
    );
}
