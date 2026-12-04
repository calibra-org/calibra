"use client";

import { type MouseEvent, useCallback, useEffect, useRef } from "react";

import { noteClick, noteImpression, type RecBeaconVariant, type RecSource, type RecWidget } from "./measure";

/** A section at least half on screen for this long counts as a viewable impression (§5.3). */
export const VIEWABLE_MS = 1000;

export interface MeasureInput {
    widget: RecWidget;
    source: RecSource;
    variant: RecBeaconVariant;
    /** The personal response's id (personal widgets only). */
    requestId?: string;
    /** The ids shown, in order (positions for clicks; nothing shown, nothing measured). */
    ids: readonly number[];
    /** One impression per value of this key (default: the shown ids); a "not interested" removal keeps it. */
    impressionKey?: string;
    /** Measure only once the widget's content is decided (an island waits for its answer). */
    enabled?: boolean;
}

/**
 * One widget's measurement (`docs/recommendations.md` §5.3, §7.2): one impression per shown list,
 * marked viewable once at least half the section was on screen for a second, and clicks on its
 * recommended cards (`[data-rec-id]`). Everything rides the page's recommendation beacon
 * (`lib/recs/measure.ts`). Spread `ref` and `onClickCapture` on the section's wrapper.
 */
export function useRecsMeasure(input: MeasureInput) {
    const ref = useRef<HTMLDivElement>(null);
    const { widget, source, variant, requestId, ids, enabled = true, impressionKey } = input;
    const key = ids.join(",");
    const impression = impressionKey ?? key;
    useEffect(() => {
        if (!enabled || key === "") return;
        const markViewable = noteImpression({ widget, source, variant });
        const element = ref.current;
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
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- one impression per impressionKey, not per removal
    }, [enabled, impression, widget, source, variant]);

    const onClickCapture = useCallback(
        (event: MouseEvent<HTMLElement>) => {
            if (!enabled) return;
            const card = (event.target as HTMLElement).closest<HTMLElement>("[data-rec-id]");
            const productId = Number(card?.dataset.recId);
            if (!Number.isInteger(productId) || productId <= 0) return;
            noteClick({
                widget,
                source,
                variant,
                product_id: productId,
                position: Math.max(0, key.split(",").map(Number).indexOf(productId)),
                ...(requestId ? { request_id: requestId } : {}),
            });
        },
        [enabled, widget, source, variant, requestId, key],
    );
    return { ref, onClickCapture };
}
