"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

import type { VariantAxis } from "#/lib/page-models/product";
import { cn } from "#/templates/bazaar/lib/cn";
import { swatchInk } from "#/templates/bazaar/lib/swatch";

import { FOCUS_RING } from "../ui/styles";

import { usePurchase } from "./purchase";

/**
 * The variant choosers, one row per axis in the shop's order. Colour axes (`color_swatch` with a
 * hex) are swatch circles, everything else (storage, size…) are pills. Terms that lead to no buyable
 * variation given the other choices are struck through and disabled; the legend reads
 * "Colour: Blue". A CTA tap with a choice missing scrolls here and rings the first open axis until
 * it is chosen.
 */
export function VariantPicker({ className }: { className?: string }) {
    const { axes, selection, choose, allowed, nudge, firstMissing } = usePurchase();
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (nudge === 0) return;
        ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, [nudge]);

    if (axes.length === 0) return null;
    return (
        <div ref={ref} className={cn("flex flex-col gap-4 scroll-mt-32", className)} data-testid="variant-picker">
            {axes.map((axis) => (
                <AxisRow
                    key={axis.attribute_id}
                    axis={axis}
                    chosen={selection[axis.attribute_id]}
                    allowed={allowed(axis)}
                    onChoose={(termId) => choose(axis.attribute_id, termId)}
                    highlight={nudge > 0 && firstMissing?.attribute_id === axis.attribute_id}
                />
            ))}
        </div>
    );
}

/**
 * One axis as a fieldset. Its padding is cancelled by negative margins so the highlight (a tinted
 * panel with an inset accent outline and a soft halo, shown when "add to cart" finds this axis
 * unchosen) never shifts the layout. The legend is floated so browsers draw it inside the box
 * rather than on the fieldset's border line.
 */
function AxisRow({
    axis,
    chosen,
    allowed,
    onChoose,
    highlight,
}: {
    axis: VariantAxis;
    chosen: number | undefined;
    allowed: Set<number>;
    onChoose: (termId: number | undefined) => void;
    highlight: boolean;
}) {
    const t = useTranslations("bazaar.pdp");
    const swatches = axis.displayType === "color_swatch" && axis.terms.some((term) => term.color);
    const chosenLabel = axis.terms.find((term) => term.id === chosen)?.label;
    return (
        <fieldset
            className={cn(
                "-mx-3 -my-2.5 rounded-card px-3 py-2.5 transition-[background-color,box-shadow] duration-300 ease-out motion-reduce:transition-none",
                highlight &&
                    "bg-accent-soft/55 shadow-[inset_0_0_0_1.5px_var(--color-accent),0_0_0_4px_color-mix(in_oklab,var(--color-accent)_14%,transparent)]",
            )}
        >
            <legend className="float-start mb-2.5 w-full text-body font-bold text-foreground">
                {axis.name}
                {chosenLabel ? (
                    <span className="font-medium text-muted-foreground">
                        {t("axisSeparator")}
                        <span className="text-foreground">{chosenLabel}</span>
                    </span>
                ) : (
                    <>
                        {" "}
                        <span className="ms-1 text-body-sm font-medium text-accent-ink">{t("chooseOne")}</span>
                    </>
                )}
            </legend>
            <div className="clear-both flex flex-wrap gap-2">
                {axis.terms.map((term) => {
                    const active = chosen === term.id;
                    const disabled = !allowed.has(term.id);
                    const toggle = () => onChoose(active ? undefined : term.id);
                    if (swatches && term.color) {
                        return (
                            <button
                                key={term.id}
                                type="button"
                                aria-pressed={active}
                                aria-label={disabled ? t("unavailableTerm", { term: term.label }) : term.label}
                                title={term.label}
                                disabled={disabled}
                                onClick={toggle}
                                className={cn(
                                    "relative grid size-11 place-items-center rounded-full border-2 transition-colors",
                                    FOCUS_RING,
                                    active ? "border-accent" : "border-transparent hover:border-border-strong",
                                    disabled && "cursor-not-allowed opacity-45",
                                )}
                            >
                                <span
                                    aria-hidden="true"
                                    className="grid size-8 place-items-center rounded-full border border-border-strong"
                                    style={{ backgroundColor: term.color }}
                                >
                                    {active ? <SwatchCheck color={term.color} /> : null}
                                </span>
                                {disabled ? (
                                    <span
                                        aria-hidden="true"
                                        className="absolute inset-x-1 top-1/2 h-0.5 -rotate-45 rounded-pill bg-muted-foreground"
                                    />
                                ) : null}
                            </button>
                        );
                    }
                    return (
                        <button
                            key={term.id}
                            type="button"
                            aria-pressed={active}
                            disabled={disabled}
                            title={disabled ? t("unavailableTerm", { term: term.label }) : undefined}
                            onClick={toggle}
                            className={cn(
                                "inline-flex h-10 min-w-12 items-center justify-center gap-1.5 rounded-control border px-3.5 text-body font-medium transition-colors",
                                FOCUS_RING,
                                active
                                    ? "border-accent bg-accent-soft font-bold text-accent-ink"
                                    : "border-border-strong bg-surface text-foreground hover:border-foreground/40",
                                disabled &&
                                    "cursor-not-allowed border-dashed bg-muted text-muted-foreground line-through hover:border-border-strong",
                            )}
                        >
                            {term.color ? (
                                <span
                                    aria-hidden="true"
                                    className="size-4 shrink-0 rounded-full border border-border-strong"
                                    style={{ backgroundColor: term.color }}
                                />
                            ) : null}
                            <bdi>{term.label}</bdi>
                        </button>
                    );
                })}
            </div>
        </fieldset>
    );
}

/** The selected mark on a swatch, inked for contrast with that swatch's own colour. */
function SwatchCheck({ color }: { color: string }) {
    const { ink, halo } = swatchInk(color);
    return (
        <Check
            aria-hidden="true"
            strokeWidth={3.25}
            className="size-4.5"
            style={{ color: ink, filter: halo ? `drop-shadow(0 0 1px ${halo}) drop-shadow(0 0 0.5px ${halo})` : undefined }}
        />
    );
}
