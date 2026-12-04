"use client";

import { Sparkles } from "lucide-react";
import { type ReactNode, useEffect, useMemo } from "react";

import type { CardProduct } from "#/lib/client/card-product";
import { usePersonalRecs, useRecsControls } from "#/lib/client/use-personal-recs";
import { hideProduct } from "#/lib/recs/device";
import { noteArm } from "#/lib/recs/measure";
import type { RecsPage, RecsWidgetRequest } from "#/lib/recs/request";
import { useRecsMeasure } from "#/lib/recs/use-measure";

import { liveWidget } from "../lib/personal";
import { ProductRail, type TitleAttrs } from "../product/product-rail";
import { useToast } from "../ui/toast";

import type { RecsControlsCopy } from "./personal-deals-why";
import { RecsNote } from "./recs-note";

/** The personal rails' copy, translated on the server. */
export interface PersonalRailCopy extends RecsControlsCopy {
    title: string;
    /** "Because you viewed “{product}”" (the product name goes in a `<bdi>`). */
    because: string;
    subtitle: string;
    /** W10: "Popular in {category}" (`{category}` is replaced by one or two names). */
    popularIn?: string;
    /** W10: how two category names join ("{a} and {b}"). */
    joinTwo?: string;
    /** W11's title and its source line. */
    picked?: string;
    pickedSubtitle?: string;
    /** W13: "For your next order" and its source line. */
    nextOrder?: string;
    nextOrderSubtitle?: string;
}

/** The rails this island can draw. */
export type PersonalRailWidget = "related_viewed" | "popular_in_categories" | "picked_for_you" | "next_order";

/** Each rail's minimum (§4.1): below it the public rail stays. */
const RAIL_MIN: Record<PersonalRailWidget, number> = {
    related_viewed: 6,
    popular_in_categories: 6,
    picked_for_you: 8,
    next_order: 4,
};

/** "Because you viewed “X”" with the product name isolated for bidi (§3.4). */
function becauseTitle(template: string, name: string) {
    const [before, after = ""] = template.split("{product}");
    return (
        <>
            {before}
            <bdi>{name}</bdi>
            {after}
        </>
    );
}

/** A personal rail's honest title and source line, per widget (§3.4). */
function personalTitle(
    key: PersonalRailWidget,
    widget: NonNullable<ReturnType<typeof liveWidget>>,
    copy: PersonalRailCopy,
    seedName: string | null | undefined,
): { title: ReactNode; subtitle: string } {
    if (key === "popular_in_categories" && copy.popularIn) {
        const names = (widget.categories ?? []).map((category) => category.name);
        const joined =
            names.length === 2 && copy.joinTwo
                ? copy.joinTwo.replace("{a}", names[0]!).replace("{b}", names[1]!)
                : (names[0] ?? "");
        return { title: copy.popularIn.replace("{category}", joined), subtitle: copy.subtitle };
    }
    if (key === "picked_for_you" && copy.picked) return { title: copy.picked, subtitle: copy.pickedSubtitle ?? copy.subtitle };
    if (key === "next_order" && widget.basis === "purchase" && copy.nextOrder) {
        return { title: copy.nextOrder, subtitle: copy.nextOrderSubtitle ?? copy.subtitle };
    }
    return { title: seedName ? becauseTitle(copy.because, seedName) : copy.title, subtitle: copy.subtitle };
}

/**
 * "Related to items you viewed" (`docs/recommendations.md` §3.4 W9, §4.8, §6.8), and the Phase 2 rails
 * that share its island: Popular in your categories (W10), Picked for you (W11) and For your next order
 * (W13, on the order confirmation). A client island over
 * a public fallback rail (best sellers or new arrivals, under the fallback's own honest title): an
 * eligible shopper in the treatment arm sees the newest views' neighbours instead, titled «مرتبط با
 * بازدیدهای شما» (or "Because you viewed X" when one view carries the list), with the source line and
 * "Why am I seeing these?" (reserved in the fallback) and "Not interested" on each card. It swaps
 * only when the personal list fills the fallback.
 */
export function PersonalRail({
    fallback,
    fallbackTitle,
    fallbackHref,
    titleAttrs,
    variant,
    copy,
    widgets,
    shownRecent,
    widgetKey = "related_viewed",
    page,
    enabled = true,
}: {
    fallback: readonly CardProduct[];
    fallbackTitle: string;
    fallbackHref?: string;
    titleAttrs?: TitleAttrs;
    variant: "plain" | "boxed";
    copy: PersonalRailCopy;
    widgets: readonly RecsWidgetRequest[];
    shownRecent: number;
    /** Which personal list replaces the fallback (default W9). */
    widgetKey?: PersonalRailWidget;
    /** The page sending the request (default the home). */
    page?: RecsPage;
    /**
     * `false` draws the fallback in the island's exact geometry (reserved line included) without asking
     * for anything: the Composer canvas, so the merchant previews the height shoppers get.
     */
    enabled?: boolean;
}) {
    const { data, settled } = usePersonalRecs(widgets, { shownRecent, page, enabled });
    const controls = useRecsControls();
    const toast = useToast();
    const widget = liveWidget(data, widgetKey);
    /** A rail scrolls sideways at one height, so the order confirmation's short complement list may show from its minimum. */
    const fill = widgetKey === "next_order" ? RAIL_MIN.next_order : Math.max(RAIL_MIN[widgetKey], fallback.length);
    const personal = widget && widget.items.length >= fill ? widget : null;
    const products = useMemo(
        () =>
            personal
                ? personal.items
                      .slice(0, fill)
                      .map((item) => item.product)
                      .filter((product) => !controls.hidden.has(product.id))
                : fallback,
        [personal, fill, fallback, controls.hidden],
    );
    const ids = useMemo(() => products.map((product) => product.id), [products]);
    const source = personal ? "personal" : "fallback";
    const measure = useRecsMeasure({
        widget: widgetKey,
        source,
        variant: data?.variant ?? "treatment",
        requestId: data?.request_id,
        ids,
        impressionKey: `${data?.request_id ?? ""}:${source}`,
        enabled: Boolean(data?.active && data.variant),
    });

    useEffect(() => {
        if (!data?.active || !data.variant) return;
        noteArm({ variant: data.variant, eligible: data.eligible, analyzed: data.analyzed });
    }, [data]);

    if (products.length === 0 && !settled) return null;
    const seedName = widgetKey === "related_viewed" || personal?.basis === "views" ? personal?.seed?.name : null;
    const { title, subtitle } = personal
        ? personalTitle(widgetKey, personal, copy, seedName)
        : { title: fallbackTitle as ReactNode, subtitle: copy.subtitle };
    const ariaLabel = personal && seedName ? copy.because.replace("{product}", seedName) : undefined;
    return (
        <div
            ref={measure.ref}
            className="relative"
            data-recs-slot={settled ? "done" : "pending"}
            onClickCapture={measure.onClickCapture}
        >
            <div className="recs-content">
                <ProductRail
                    title={title}
                    ariaLabel={ariaLabel}
                    titleAttrs={personal ? undefined : titleAttrs}
                    icon={Sparkles}
                    href={personal ? undefined : fallbackHref}
                    products={products}
                    variant={variant}
                    note={<RecsNote subtitle={subtitle} personal={Boolean(personal)} off={!controls.on} copy={copy} />}
                    markRecs={Boolean(data?.active)}
                    dismiss={
                        personal
                            ? {
                                  label: copy.notInterested,
                                  onDismiss: (id) => {
                                      hideProduct(id);
                                      toast({ title: copy.hidden });
                                  },
                              }
                            : undefined
                    }
                />
            </div>
            <div aria-hidden="true" className="recs-skeleton rounded-banner bg-muted" />
        </div>
    );
}
