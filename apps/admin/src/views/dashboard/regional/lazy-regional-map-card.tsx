"use client";

import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";

/** How far below the viewport the card starts loading, so it is usually ready before it scrolls in. */
const PRELOAD_MARGIN = "800px 0px";

const RegionalMapCard = dynamic(() => import("./regional-map-card").then((m) => m.RegionalMapCard), {
    ssr: false,
    loading: () => <RegionalMapPlaceholder />,
});

/**
 * Same frame as the card's own loading state — title, three KPI tiles, the 500px map and the
 * side column — so swapping in the real card does not shift the dashboard below it.
 */
function RegionalMapPlaceholder() {
    const t = useTranslations("Dashboard.regional");
    return (
        <Card aria-busy="true">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0 pb-2">
                <div>
                    <CardTitle className="text-base">{t("title")}</CardTitle>
                    <CardDescription>{t("subtitle")}</CardDescription>
                </div>
                <Skeleton className="h-8 w-64" />
            </CardHeader>
            <CardContent>
                <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <Skeleton className="h-[4.5rem]" />
                        <Skeleton className="h-[4.5rem]" />
                        <Skeleton className="h-[4.5rem]" />
                    </div>
                    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
                        <Skeleton className="h-[500px] xl:col-span-2" />
                        <Skeleton className="h-[500px]" />
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}

/**
 * The regional map sits below the dashboard fold and is the heaviest widget on it (31 animated
 * province paths, a label-contrast pass, the map vendor data). Mounting it with everything else
 * made it part of the cold-load long task; this gate defers both its code and its first render
 * (and its data fetch) until it nears the viewport.
 */
export function LazyRegionalMapCard() {
    const anchorRef = useRef<HTMLDivElement | null>(null);
    const [near, setNear] = useState(false);

    useEffect(() => {
        const anchor = anchorRef.current;
        if (near || anchor === null) return;
        if (typeof IntersectionObserver === "undefined") {
            setNear(true);
            return;
        }
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) setNear(true);
            },
            { rootMargin: PRELOAD_MARGIN },
        );
        observer.observe(anchor);
        return () => observer.disconnect();
    }, [near]);

    if (near) return <RegionalMapCard />;
    return (
        <div ref={anchorRef}>
            <RegionalMapPlaceholder />
        </div>
    );
}
