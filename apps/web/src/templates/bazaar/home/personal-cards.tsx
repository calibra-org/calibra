"use client";

import { useEffect, useMemo, type ReactNode } from "react";

import { useMoney } from "#/components/money";
import { usePersonalRecs, useRecsControls } from "#/lib/client/use-personal-recs";
import { minorToMajorInput } from "#/lib/format";
import { productImageSrc } from "#/lib/product-image";
import { noteArm } from "#/lib/recs/measure";
import type { RecsWidgetRequest } from "#/lib/recs/request";
import { useRecsMeasure } from "#/lib/recs/use-measure";
import { routes } from "#/lib/routes";

import { liveWidget, mergeOfferCards, type OfferCardData, type PersonalCardCopy, personalOfferCards } from "../lib/personal";
import { productHref, saleDiscount } from "../lib/product";

import { OfferCards } from "./offer-cards";
import type { RecsControlsCopy } from "./personal-deals-why";
import { RecsNote } from "./recs-note";

/** The offer cards' personal copy, translated on the server. */
export interface PersonalCardsCopy extends PersonalCardCopy, RecsControlsCopy {
    label: string;
    cta: string;
    /** The source line under the section ("Based on your views in this shop"). */
    note: string;
}

/** One personal card's measurement (its own widget code: keep shopping, picks or the deals card). */
function MeasuredCard({
    card,
    requestId,
    children,
}: {
    card: OfferCardData;
    requestId: string | undefined;
    children: ReactNode;
}) {
    const ids = useMemo(() => card.tiles.map((tile) => tile.recId ?? 0).filter((id) => id > 0), [card]);
    const measure = useRecsMeasure({
        widget: card.widget ?? "category_picks",
        source: "personal",
        variant: "treatment",
        requestId,
        ids: ids.length > 0 ? ids : [card.categoryId ?? 0],
        impressionKey: `${requestId ?? ""}:${card.key}`,
        enabled: Boolean(card.widget),
    });
    return (
        <div ref={measure.ref} onClickCapture={measure.onClickCapture} className="h-full">
            {children}
        </div>
    );
}

/**
 * The home's offer cards with their personal mode (`docs/recommendations.md` §3.4 W5, W6, W8 card;
 * §4.8; D13). A client island over today's cards (rendered by the server in the same geometry): for
 * an eligible shopper in the treatment arm the cards become "Keep shopping for {category}",
 * "{category} picks for you" (sub-category or product tiles) and one "Deals for you" card, and the
 * slots left over keep today's cards for other categories, so the row never changes size. Every
 * card reserves its subtitle line, and the section's "Why am I seeing these?" line is reserved too.
 */
export function PersonalOfferCards({
    fallback,
    copy,
    widgets,
    shownRecent,
    enabled = true,
}: {
    fallback: readonly OfferCardData[];
    copy: PersonalCardsCopy;
    widgets: readonly RecsWidgetRequest[];
    shownRecent: number;
    /**
     * `false` draws the fallback in the island's exact geometry (reserved line included) without asking
     * for anything: the Composer canvas, so the merchant previews the height shoppers get.
     */
    enabled?: boolean;
}) {
    const { data, settled } = usePersonalRecs(widgets, { shownRecent, enabled: enabled && fallback.length > 0 });
    const controls = useRecsControls();
    const widget = liveWidget(data, "offer_cards");
    const money = useMoney();
    const cards = useMemo(() => {
        if (!widget?.cards) return null;
        const personal = personalOfferCards(widget.cards, copy, {
            category: (category) => routes.category.generate({ slug: category.slug ?? String(category.id) }),
            product: productHref,
            image: productImageSrc,
            percent: saleDiscount,
            priceBand: (category, priceMax) =>
                routes.category.generate(
                    { slug: category.slug ?? String(category.id) },
                    { max: minorToMajorInput(priceMax, money.config) },
                ),
            price: (minor) => money.format(minor),
        });
        return mergeOfferCards(personal, fallback);
    }, [widget, copy, fallback, money]);
    const shown = cards ?? fallback;
    const personal = cards !== null;

    useEffect(() => {
        if (!data?.active || !data.variant) return;
        noteArm({ variant: data.variant, eligible: data.eligible, analyzed: data.analyzed });
    }, [data]);

    /** One impression for the section's fallback (holdout, or no personal card), like every other widget. */
    const fallbackMeasure = useRecsMeasure({
        widget: "category_picks",
        source: "fallback",
        variant: data?.variant ?? "treatment",
        requestId: data?.request_id,
        ids: [1],
        impressionKey: `${data?.request_id ?? ""}:fallback`,
        enabled: Boolean(data?.active && data.variant && !personal),
    });

    return (
        <div ref={fallbackMeasure.ref} className="relative flex flex-col gap-2" data-recs-slot={settled ? "done" : "pending"}>
            <div className="recs-content flex flex-col gap-2">
                <RecsNote subtitle={copy.note} personal={personal} off={!controls.on} copy={copy} />
                <OfferCards
                    cards={shown}
                    label={copy.label}
                    cta={copy.cta}
                    wrap={
                        personal
                            ? (card, node) => (
                                  <MeasuredCard key={card.key} card={card} requestId={data?.request_id}>
                                      {node}
                                  </MeasuredCard>
                              )
                            : undefined
                    }
                />
            </div>
            <div aria-hidden="true" className="recs-skeleton rounded-banner bg-muted" />
        </div>
    );
}
