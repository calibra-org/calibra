"use client";

import { Sparkles } from "lucide-react";
import { useEffect, useMemo } from "react";

import type { CardProduct } from "#/lib/client/card-product";
import { usePersonalRecs, useRecsControls } from "#/lib/client/use-personal-recs";
import { hideProduct } from "#/lib/recs/device";
import { noteArm } from "#/lib/recs/measure";
import type { RecsWidgetRequest } from "#/lib/recs/request";
import { useRecsMeasure } from "#/lib/recs/use-measure";

import { liveWidget } from "../lib/personal";
import { ProductRail, type TitleAttrs } from "../product/product-rail";
import { useToast } from "../ui/toast";

import type { RecsControlsCopy } from "./personal-deals-why";
import { RecsNote } from "./recs-note";

/** W9's copy, translated on the server. */
export interface PersonalRailCopy extends RecsControlsCopy {
    title: string;
    /** "Because you viewed “{product}”" (the product name goes in a `<bdi>`). */
    because: string;
    subtitle: string;
}

/** W9 needs at least this many items (§4.8). */
const RELATED_MIN = 6;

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

/**
 * "Related to items you viewed" (`docs/recommendations.md` §3.4 W9, §4.8, §6.8). A client island over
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
}: {
    fallback: readonly CardProduct[];
    fallbackTitle: string;
    fallbackHref?: string;
    titleAttrs?: TitleAttrs;
    variant: "plain" | "boxed";
    copy: PersonalRailCopy;
    widgets: readonly RecsWidgetRequest[];
    shownRecent: number;
}) {
    const { data, settled } = usePersonalRecs(widgets, { shownRecent });
    const controls = useRecsControls();
    const toast = useToast();
    const widget = liveWidget(data, "related_viewed");
    const fill = Math.max(RELATED_MIN, fallback.length);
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
        widget: "related_viewed",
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
    const seedName = personal?.seed?.name;
    const title = personal ? (seedName ? becauseTitle(copy.because, seedName) : copy.title) : fallbackTitle;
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
                    note={<RecsNote subtitle={copy.subtitle} personal={Boolean(personal)} off={!controls.on} copy={copy} />}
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
