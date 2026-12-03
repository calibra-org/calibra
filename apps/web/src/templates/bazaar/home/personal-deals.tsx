"use client";

import dynamic from "next/dynamic";
import { type MouseEvent, useEffect, useMemo, useRef, useState } from "react";

import type { CardProduct } from "#/lib/client/card-product";
import { usePersonalRecs } from "#/lib/client/use-personal-recs";
import { noteArm, noteClick, noteImpression } from "#/lib/recs/measure";
import { cn } from "#/templates/bazaar/lib/cn";

import { onlyLiveDeals } from "../lib/product";
import { DealsRail, type TitleAttrs } from "../product/product-rail";
import { FOCUS_RING } from "../ui/styles";

import { personalSwap } from "./personal-swap";

const loadWhy = () => import("./personal-deals-why").then((m) => m.PersonalDealsWhy);
/** The Why sheet (Base UI drawer) is fetched only when a shopper first sees the personal band. */
const PersonalDealsWhy = dynamic(loadWhy, { ssr: false });

/** The band's personal-mode copy, translated on the server (the home ships no `bazaar.home` messages). */
export interface PersonalDealsCopy {
    title: string;
    subtitle: string;
    why: string;
    whyBody: string;
    whyDeals: string;
    close: string;
    priceDrop: string;
}

/** A section at least half on screen for this long counts as a viewable impression (§5.3). */
const VIEWABLE_MS = 1000;

/**
 * The deals band with its personal mode, "Deals for you" (`docs/recommendations.md` §3.4 W8, §6.8,
 * D9, D12). A client island over the band's public fallback: the server renders exactly today's band
 * (the merchant's deals under the merchant's title), and the island asks the page's one personal
 * request. It swaps in the personal order only when the shopper is eligible, in the treatment arm,
 * and the personal list fills the fallback's slots; otherwise the fallback simply stays. The personal
 * band always uses the platform's tested title (never a personal-price promise, PR-10) with its
 * subtitle and "Why am I seeing these?", and the line they sit on is reserved (hidden) in the
 * fallback too, so a swap never shifts the page.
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
}) {
    const fallback = useMemo(() => onlyLiveDeals(products), [products]);
    const widgets = useMemo(() => [{ key: "deals_for_you" as const, count: Math.min(16, Math.max(4, count)) }], [count]);
    const { data, settled } = usePersonalRecs(widgets, { shownRecent, enabled: fallback.length > 0 });
    const swap = personalSwap(data, "deals_for_you", fallback.length);
    const shown = swap ? swap.products : fallback;
    const source = swap ? "personal" : "fallback";
    const [why, setWhy] = useState(false);
    const box = useRef<HTMLDivElement>(null);

    /** One impression per answer, and the visit's arm; viewable after a second at half visibility. */
    useEffect(() => {
        if (!data?.active || !data.variant) return;
        noteArm({ variant: data.variant, eligible: data.eligible, analyzed: data.analyzed });
        const markViewable = noteImpression({ widget: "deals_for_you", source, variant: data.variant });
        const element = box.current;
        if (!element || typeof IntersectionObserver === "undefined") return;
        let timer: number | undefined;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry?.isIntersecting) {
                    timer = window.setTimeout(() => {
                        markViewable();
                        observer.disconnect();
                    }, VIEWABLE_MS);
                } else if (timer !== undefined) {
                    window.clearTimeout(timer);
                }
            },
            { threshold: 0.5 },
        );
        observer.observe(element);
        return () => {
            observer.disconnect();
            if (timer !== undefined) window.clearTimeout(timer);
        };
    }, [data, source]);

    const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
        if (!data?.active || !data.variant) return;
        const card = (event.target as HTMLElement).closest<HTMLElement>("[data-rec-id]");
        const productId = Number(card?.dataset.recId);
        if (!Number.isInteger(productId) || productId <= 0) return;
        noteClick({
            widget: "deals_for_you",
            source,
            variant: data.variant,
            product_id: productId,
            position: Math.max(
                0,
                shown.findIndex((product) => product.id === productId),
            ),
            request_id: data.request_id,
        });
    };

    const note = (
        <span
            className={cn("flex flex-col items-center gap-0.5 text-caption leading-4 text-deal-foreground", !swap && "invisible")}
            aria-hidden={swap ? undefined : true}
        >
            <span>{copy.subtitle}</span>
            <button
                type="button"
                tabIndex={swap ? undefined : -1}
                onClick={() => setWhy(true)}
                className={cn("rounded-[0.2rem] underline decoration-dotted underline-offset-2", FOCUS_RING)}
            >
                {copy.why}
            </button>
        </span>
    );

    return (
        <div ref={box} className="relative" data-recs-slot={settled ? "done" : "pending"} onClickCapture={onClickCapture}>
            <div className="recs-content">
                <DealsRail
                    title={swap ? copy.title : title}
                    titleAttrs={swap ? undefined : titleAttrs}
                    products={shown}
                    endsAt={endsAt}
                    href={href}
                    note={note}
                    badgeFor={swap ? (id) => (swap.priceDrops.has(id) ? copy.priceDrop : undefined) : undefined}
                    markRecs={Boolean(data?.active)}
                />
            </div>
            <div aria-hidden="true" className="recs-skeleton -mx-4 rounded-none bg-band lg:mx-0 lg:rounded-banner" />
            {swap ? (
                <PersonalDealsWhy
                    open={why}
                    onOpenChange={setWhy}
                    title={copy.why}
                    body={copy.whyBody}
                    deals={copy.whyDeals}
                    close={copy.close}
                />
            ) : null}
        </div>
    );
}
