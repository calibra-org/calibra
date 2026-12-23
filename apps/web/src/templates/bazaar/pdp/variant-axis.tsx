import { Check } from "lucide-react";
import { useTranslations } from "next-intl";

import type { VariantAxis } from "#/lib/page-models/product";
import { cn } from "#/templates/bazaar/lib/cn";
import { swatchInk } from "#/templates/bazaar/lib/swatch";

import { FOCUS_RING } from "../ui/styles";

/** The axes' stack. */
export const VARIANT_AXES = "flex flex-col gap-4";

/**
 * One axis as a fieldset. Its padding is cancelled by negative margins so the highlight (a tinted
 * panel with an inset accent outline and a soft halo, shown when "add to cart" finds this axis
 * unchosen) never shifts the layout. The legend is floated so browsers draw it inside the box
 * rather than on the fieldset's border line. The options keep a swatch row's height, so an axis is
 * the same size whether it shows colours or labels. No hooks beyond the copy: the page's loading
 * state draws the same rows on the server, without `onChoose`.
 */
export function AxisRow({
    axis,
    chosen,
    allowed,
    buyable,
    onChoose,
    highlight = false,
}: {
    axis: VariantAxis;
    chosen: number | undefined;
    /** Terms that go with the other choices. */
    allowed: Set<number>;
    /** Terms that can be bought at all. */
    buyable: Set<number>;
    onChoose?: (termId: number | undefined) => void;
    highlight?: boolean;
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
            <div className="clear-both flex min-h-11 flex-wrap items-center gap-2">
                {axis.terms.map((term) => {
                    const active = chosen === term.id;
                    const disabled = !buyable.has(term.id);
                    /** Bought only with another choice than the current one: set aside, yet one tap away. */
                    const aside = !disabled && !active && !allowed.has(term.id);
                    let note: string | undefined;
                    if (disabled) note = t("soldOutTerm", { term: term.label });
                    else if (aside) note = t("otherChoiceTerm", { term: term.label });
                    const toggle = onChoose ? () => onChoose(active ? undefined : term.id) : undefined;
                    if (swatches && term.color) {
                        return (
                            <button
                                key={term.id}
                                type="button"
                                aria-pressed={active}
                                aria-label={note ?? term.label}
                                title={note ?? term.label}
                                disabled={disabled}
                                onClick={toggle}
                                className={cn(
                                    "relative grid size-11 place-items-center rounded-full border-2 transition-colors",
                                    FOCUS_RING,
                                    active && "border-accent",
                                    aside && "border-dashed border-border-strong hover:border-foreground/40",
                                    !active && !aside && "border-transparent hover:border-border-strong",
                                    disabled && "cursor-not-allowed opacity-45",
                                )}
                            >
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "grid size-8 place-items-center rounded-full border border-border-strong transition-opacity",
                                        aside && "opacity-60",
                                    )}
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
                            title={note}
                            aria-label={note}
                            onClick={toggle}
                            className={cn(
                                "inline-flex h-10 min-w-12 items-center justify-center gap-1.5 rounded-control border px-3.5 text-body font-medium transition-colors",
                                FOCUS_RING,
                                active
                                    ? "border-accent bg-accent-soft font-bold text-accent-ink"
                                    : "border-border-strong bg-surface text-foreground hover:border-foreground/40",
                                aside && "border-dashed text-muted-foreground hover:text-foreground",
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
