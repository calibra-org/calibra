"use client";

import { Sparkles } from "lucide-react";
import { useEffect, useMemo } from "react";

import { usePersonalRecs } from "#/lib/client/use-personal-recs";
import { noteArm } from "#/lib/recs/measure";
import type { RecsWidgetRequest } from "#/lib/recs/request";
import { useRecsMeasure } from "#/lib/recs/use-measure";
import { routes } from "#/lib/routes";

import { liveWidget } from "../lib/personal";
import { DESKTOP_QUERY, useMediaQuery } from "../lib/use-media-query";
import { ChipLink } from "../ui/chip";

import { useListing } from "./listing-context";
import { shortcutHref } from "./shortcut-href";

/**
 * "Your shortcuts in this category" (`docs/recommendations-reference.md`, W19): at the END of a
 * category listing's chip bar, the label «بر اساس بازدیدهای شما» then up to two child categories and two
 * brands the shopper viewed at least twice, each an existing filter of this listing with 4+ products
 * behind it. A client island: the API answers only for a live shop's treatment arm with evidence;
 * otherwise nothing is drawn and the normal chip bar stays. They are appended after the sort and filter
 * controls (the phone chip scroller, the desktop sort row before the result count), so nothing the
 * shopper may be reaching for moves when they land. Price is never a personal chip.
 *
 * Rendered twice by the listing (the phone chip bar and the desktop sort row); each instance draws only
 * at its own breakpoint, so the page measures one impression.
 */
export function CategoryShortcuts({ categoryId, at, label }: { categoryId: number; at: "mobile" | "desktop"; label: string }) {
    const desktop = useMediaQuery(DESKTOP_QUERY);
    const mine = at === "desktop" ? desktop : !desktop;
    const { pathname, params } = useListing();
    const widgets = useMemo<RecsWidgetRequest[]>(
        () => [{ key: "category_shortcuts", count: 4, category_id: categoryId }],
        [categoryId],
    );
    const { data } = usePersonalRecs(widgets, { page: "category", enabled: mine });
    const widget = liveWidget(data, "category_shortcuts");
    const chips = widget?.chips ?? [];
    const measure = useRecsMeasure({
        widget: "category_shortcuts",
        source: "personal",
        variant: "treatment",
        requestId: data?.request_id,
        ids: chips.map((chip) => chip.id),
        enabled: mine && chips.length > 0,
    });

    useEffect(() => {
        if (!mine || !data?.active || !data.variant) return;
        noteArm({ variant: data.variant, eligible: data.eligible, analyzed: data.analyzed });
    }, [data, mine]);

    if (!mine || chips.length === 0) return null;
    return (
        <nav ref={measure.ref} className="flex shrink-0 items-center gap-2" aria-label={label}>
            <span aria-hidden="true" className="my-1 w-px shrink-0 self-stretch bg-divider" />
            <span className="flex shrink-0 items-center gap-1 text-body-sm font-bold text-muted-foreground">
                <Sparkles aria-hidden="true" className="size-4 text-accent-ink" />
                {label}
            </span>
            {chips.map((chip) => (
                <ChipLink
                    key={`${chip.kind}-${chip.id}`}
                    href={
                        chip.kind === "category"
                            ? routes.category.generate({ slug: chip.slug ?? String(chip.id) })
                            : shortcutHref(pathname, params, chip.slug ?? String(chip.id))
                    }
                >
                    <bdi>{chip.name}</bdi>
                </ChipLink>
            ))}
        </nav>
    );
}
