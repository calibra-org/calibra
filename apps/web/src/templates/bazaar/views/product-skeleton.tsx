import { useTranslations } from "next-intl";

import { ShellHide } from "../shell/shell-hide";
import { Skeleton } from "../ui/feedback";
import { Container } from "../ui/layout";

/**
 * The product page's loading state, on the final layout's geometry: the phone toolbar, breadcrumb,
 * square gallery, title/chips/variants/features and the sticky buy bar; on desktop the three
 * columns with the buy box.
 */
export function ProductSkeleton() {
    const t = useTranslations("bazaar.common");
    return (
        <>
            <ShellHide parts={["mobile-header", "bottom-nav"]} />
            <div className="sticky top-0 z-header flex h-14 items-center gap-2 border-b border-divider bg-surface px-3 lg:hidden">
                <Skeleton shape="circle" className="size-9" />
                <span className="flex-1" />
                <Skeleton shape="circle" className="size-9" />
                <Skeleton shape="circle" className="size-9" />
                <Skeleton shape="circle" className="size-9" />
            </div>
            <Container as="section" className="pb-28 lg:pb-12">
                <output aria-busy="true" className="block">
                    <span className="sr-only">{t("loading")}</span>
                    <div className="flex h-12 items-center gap-2 lg:h-14">
                        <Skeleton shape="line" className="w-12" />
                        <Skeleton shape="line" className="w-20" />
                        <Skeleton shape="line" className="w-16" />
                    </div>
                    <div className="grid gap-4 lg:grid-cols-12 lg:gap-6 xl:gap-8">
                        <div className="flex gap-3 lg:col-span-5">
                            <div className="hidden w-10 flex-col gap-2 lg:flex">
                                <Skeleton shape="circle" className="size-10" />
                                <Skeleton shape="circle" className="size-10" />
                            </div>
                            <div className="flex flex-1 flex-col gap-3">
                                <Skeleton className="aspect-square w-full rounded-tile" />
                                <div className="hidden gap-2 lg:flex">
                                    {Array.from({ length: 5 }, (_, i) => (
                                        <Skeleton key={i} className="size-18" />
                                    ))}
                                </div>
                            </div>
                        </div>
                        <div className="flex flex-col gap-4 lg:col-span-4">
                            <Skeleton shape="line" className="mt-3 w-32" />
                            <Skeleton shape="line" className="h-5 w-full" />
                            <Skeleton shape="line" className="h-5 w-3/4" />
                            <div className="flex gap-2">
                                <Skeleton className="h-8 w-24 rounded-pill" />
                                <Skeleton className="h-8 w-28 rounded-pill" />
                            </div>
                            <Skeleton shape="line" className="mt-2 w-24" />
                            <div className="flex gap-2">
                                <Skeleton shape="circle" className="size-11" />
                                <Skeleton shape="circle" className="size-11" />
                                <Skeleton shape="circle" className="size-11" />
                            </div>
                            <div className="flex gap-2 overflow-hidden lg:grid lg:grid-cols-2">
                                {Array.from({ length: 4 }, (_, i) => (
                                    <Skeleton key={i} className="h-14 w-36 shrink-0 lg:w-auto" />
                                ))}
                            </div>
                            <Skeleton className="h-28 w-full rounded-tile lg:hidden" />
                        </div>
                        <div className="hidden lg:col-span-3 lg:block">
                            <div className="flex flex-col gap-4 rounded-tile border border-divider p-4">
                                <Skeleton shape="line" className="w-24" />
                                <Skeleton shape="line" className="w-full" />
                                <Skeleton shape="line" className="w-5/6" />
                                <Skeleton shape="line" className="ms-auto h-5 w-32" />
                                <Skeleton className="h-12 w-full" />
                            </div>
                        </div>
                    </div>
                </output>
            </Container>
            <div className="fixed inset-x-0 bottom-0 z-sticky-bar flex items-center gap-3 border-t border-divider bg-surface px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:hidden">
                <Skeleton className="h-12 flex-1" />
                <Skeleton shape="line" className="h-5 w-28" />
            </div>
        </>
    );
}
