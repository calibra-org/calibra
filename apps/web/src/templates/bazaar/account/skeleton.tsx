import { useTranslations } from "next-intl";

import { Skeleton } from "../ui/feedback";

/**
 * The account pages' loading state, inside the account shell (the sidebar stays put): the phone
 * toolbar's height, a heading bar on desktop, a tab strip and three card blocks shaped like order
 * or list rows — the geometry every account page settles into, so nothing jumps when it lands.
 */
export function AccountSkeleton() {
    const t = useTranslations("bazaar.common");
    return (
        <output aria-busy="true" className="block">
            <span className="sr-only">{t("loading")}</span>
            <div className="flex h-14 items-center gap-3 border-b border-divider px-4 lg:hidden">
                <Skeleton shape="circle" className="size-8" />
                <Skeleton shape="line" className="h-4 w-32" />
            </div>
            <div className="flex flex-col gap-4 px-4 pt-4 lg:px-0 lg:pt-0">
                <Skeleton shape="line" className="hidden h-6 w-48 lg:block" />
                <div className="flex gap-4 border-b border-divider pb-3">
                    {Array.from({ length: 4 }, (_, i) => (
                        <Skeleton key={i} shape="line" className="h-4 w-16" />
                    ))}
                </div>
                {Array.from({ length: 3 }, (_, i) => (
                    <div key={i} className="flex flex-col gap-3 rounded-tile border border-divider p-4">
                        <div className="flex gap-2">
                            <Skeleton shape="line" className="h-5 w-20" />
                            <Skeleton shape="line" className="h-5 w-24" />
                        </div>
                        <Skeleton shape="line" className="w-2/3" />
                        <div className="flex gap-2">
                            {Array.from({ length: 4 }, (_, j) => (
                                <Skeleton key={j} className="size-16" />
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </output>
    );
}
