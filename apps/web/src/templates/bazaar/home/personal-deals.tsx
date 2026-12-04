"use client";

import { useEffect, useMemo } from "react";

import type { CardProduct } from "#/lib/client/card-product";
import { usePersonalRecs, useRecsControls } from "#/lib/client/use-personal-recs";
import { hideProduct } from "#/lib/recs/device";
import { noteArm } from "#/lib/recs/measure";
import type { RecsWidgetRequest } from "#/lib/recs/request";
import { useRecsMeasure } from "#/lib/recs/use-measure";

import { onlyLiveDeals } from "../lib/product";
import { DealsRail, type TitleAttrs } from "../product/product-rail";
import { useToast } from "../ui/toast";

import type { RecsControlsCopy } from "./personal-deals-why";
import { personalSwap } from "./personal-swap";
import { RecsNote } from "./recs-note";

/** The band's personal-mode copy, translated on the server (the home ships no `bazaar.home` messages). */
export interface PersonalDealsCopy extends RecsControlsCopy {
    title: string;
    subtitle: string;
    priceDrop: string;
}

/**
 * The deals band with its personal mode, "Deals for you" (`docs/recommendations.md` §3.4 W8, §6.8,
 * D9, D12). A client island over the band's public fallback: the server renders exactly today's band
 * (the merchant's deals under the merchant's title), and the island reads the page's one personal
 * request (`widgets`: the same list every island of the page passes). It swaps in the personal order
 * only when the shopper is eligible, in the treatment arm, and the personal list fills the fallback's
 * slots; otherwise the fallback simply stays. The personal band always uses the platform's tested
 * title (never a personal-price promise, PR-10) with its subtitle and "Why am I seeing these?", and
 * the line they sit on is reserved (hidden) in the fallback too, so a swap never shifts the page.
 * "Not interested" removes a card at once and keeps it out of every later list (§8.2).
 *
 * No flash: a browser that keeps viewed products is marked before first paint (`data-recs`, the head
 * script in the bazaar layout), and CSS shows a same-size skeleton in this slot until the answer
 * lands, for at most 600 ms (`[data-recs-slot]` in `styles.css`).
 *
 * Measurement (both arms alike): one impression per page view (viewable after a second at half
 * visibility), clicks on the band's cards, and the visit's arm (`lib/recs/measure.ts`).
 */
export function PersonalDeals({
    products,
    count,
    endsAt,
    href,
    title,
    titleAttrs,
    copy,
    shownRecent,
    widgets,
    enabled = true,
}: {
    /** The public fallback, already cut to the band's count. */
    products: readonly CardProduct[];
    count: number;
    endsAt: string | null;
    href: string;
    /** The band's normal title (the merchant's, else the template's). */
    title: string;
    titleAttrs?: TitleAttrs;
    copy: PersonalDealsCopy;
    /** How many recently viewed items the page's own rail shows (they get no "seen" boost). */
    shownRecent: number;
    /** The page's personal widgets (one request per page); defaults to this band alone. */
    widgets?: readonly RecsWidgetRequest[];
    /**
     * `false` draws the fallback in the island's exact geometry (reserved line included) without asking
     * for anything: the Composer canvas, so the merchant previews the height shoppers get.
     */
    enabled?: boolean;
}) {
    const fallback = useMemo(() => onlyLiveDeals(products), [products]);
    const own = useMemo(() => [{ key: "deals_for_you" as const, count: Math.min(16, Math.max(4, count)) }], [count]);
    const { data, settled } = usePersonalRecs(widgets ?? own, { shownRecent, enabled: enabled && fallback.length > 0 });
    const controls = useRecsControls();
    const toast = useToast();
    const swap = personalSwap(data, "deals_for_you", fallback.length);
    const shown = swap ? swap.products.filter((product) => !controls.hidden.has(product.id)) : fallback;
    const source = swap ? "personal" : "fallback";
    const ids = useMemo(() => shown.map((product) => product.id), [shown]);
    const measure = useRecsMeasure({
        widget: "deals_for_you",
        source,
        variant: data?.variant ?? "treatment",
        requestId: data?.request_id,
        ids,
        impressionKey: `${data?.request_id ?? ""}:${source}`,
        enabled: Boolean(data?.active && data.variant),
    });

    /** The visit's arm, once per answer. */
    useEffect(() => {
        if (!data?.active || !data.variant) return;
        noteArm({ variant: data.variant, eligible: data.eligible, analyzed: data.analyzed });
    }, [data]);

    const dismiss = swap
        ? {
              label: copy.notInterested,
              onDismiss: (id: number) => {
                  hideProduct(id);
                  toast({ title: copy.hidden });
              },
          }
        : undefined;

    return (
        <div
            ref={measure.ref}
            className="relative"
            data-recs-slot={settled ? "done" : "pending"}
            onClickCapture={measure.onClickCapture}
        >
            <div className="recs-content">
                <DealsRail
                    title={swap ? copy.title : title}
                    titleAttrs={swap ? undefined : titleAttrs}
                    products={shown}
                    endsAt={endsAt}
                    href={href}
                    note={
                        <RecsNote subtitle={copy.subtitle} personal={Boolean(swap)} off={!controls.on} copy={copy} tone="deal" />
                    }
                    badgeFor={swap ? (id) => (swap.priceDrops.has(id) ? copy.priceDrop : undefined) : undefined}
                    markRecs={Boolean(data?.active)}
                    dismiss={dismiss}
                />
            </div>
            <div aria-hidden="true" className="recs-skeleton -mx-4 rounded-none bg-band lg:mx-0 lg:rounded-banner" />
        </div>
    );
}
