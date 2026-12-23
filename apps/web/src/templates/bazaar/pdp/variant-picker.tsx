"use client";

import { useEffect, useRef } from "react";

import { viewAxis, waysToTerm } from "#/lib/variations";
import { cn } from "#/templates/bazaar/lib/cn";

import { usePurchase } from "./purchase";
import { AxisRow, choiceWords, VARIANT_AXES } from "./variant-axis";

/** How many "switch to" buttons a missing option offers at most. */
const MAX_WAYS = 3;

/**
 * The variant choosers, one row per axis in the shop's order. Colour axes (`color_swatch` with a
 * hex) are swatch circles, everything else (storage, size…) are pills; the legend reads
 * "Colour: Blue". An axis is narrowed only by those above it (`viewAxis`): every colour stays open,
 * and the sizes a colour does not come in are crossed out with the reason in words. Tapping one of
 * those names the colour that has it, one tap away. A new colour that does not come in the chosen
 * size drops the size, says so and rings its row. A CTA tap with a choice missing scrolls here and
 * rings the first open axis until it is chosen.
 */
export function VariantPicker({ className }: { className?: string }) {
    const { axes, variations, selection, choose, asked, askAbout, nudge, firstMissing } = usePurchase();
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (nudge === 0) return;
        ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, [nudge]);

    /** The reason opens under its row: on a phone, bring it out from behind the buy bar. */
    useEffect(() => {
        if (asked) ref.current?.querySelector("[data-asked]")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, [asked]);

    if (axes.length === 0) return null;
    return (
        <div ref={ref} className={cn(VARIANT_AXES, "scroll-mt-32", className)} data-testid="variant-picker">
            {axes.map((axis) => {
                const id = axis.attribute_id;
                const view = viewAxis(variations, axes, axis, selection);
                const askedTerm = asked?.attributeId === id && !view.allowed.has(asked.termId) ? asked.termId : undefined;
                const way = askedTerm === undefined ? null : waysToTerm(variations, axes, axis, askedTerm, selection);
                return (
                    <AxisRow
                        key={id}
                        axis={axis}
                        chosen={selection[id]}
                        view={view}
                        within={choiceWords(axes, view.within, (other) => selection[other])}
                        onChoose={(termId) =>
                            termId === undefined || view.allowed.has(termId) ? choose(id, termId) : askAbout(id, termId)
                        }
                        asked={askedTerm}
                        ways={(way?.termIds ?? []).slice(0, MAX_WAYS).map((termId) => ({
                            termId,
                            label: choiceWords(axes, [way!.attributeId], () => termId),
                            color:
                                axes
                                    .find((other) => other.attribute_id === way!.attributeId)
                                    ?.terms.find((term) => term.id === termId)?.color ?? null,
                            onChoose: () => choose(way!.attributeId, termId, { attributeId: id, termId: askedTerm! }),
                        }))}
                        highlight={
                            (askedTerm !== undefined && selection[id] === undefined) ||
                            (nudge > 0 && firstMissing?.attribute_id === id)
                        }
                    />
                );
            })}
        </div>
    );
}
