import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { VariantAxis } from "#/lib/page-models/product";
import type { AxisView } from "#/lib/variations";
import { cn } from "#/templates/bazaar/lib/cn";
import { swatchInk } from "#/templates/bazaar/lib/swatch";

import { FOCUS_RING } from "../ui/styles";

import { AxisNote } from "./axis-note";

/** The axes' stack. */
export const VARIANT_AXES = "flex flex-col gap-4";

/** A way out of a missing option: the choice above that has it. */
export interface AxisWay {
    termId: number;
    /** The other choice in words ("colour Black"). */
    label: string;
    color: string | null;
    onChoose: () => void;
}

/**
 * One axis as a fieldset. Its padding is cancelled by negative margins so the highlight (a tinted
 * panel with an inset accent outline and a soft halo, shown when this axis needs a choice) never
 * shifts the layout. The legend is floated so browsers draw it inside the box rather than on the
 * fieldset's border line. The options keep a swatch row's height, so an axis is the same size whether
 * it shows colours or labels.
 *
 * An option has two looks: normal (can be had) and crossed out (cannot, with the choices above), and
 * whenever one is crossed out the line below says why. A crossed-out option can still be tapped: the
 * line then speaks about that one and offers the choice that has it. The page's loading state draws
 * the same rows on the server, without `onChoose`.
 */
export function AxisRow({
    axis,
    chosen,
    view,
    within,
    onChoose,
    asked,
    ways = [],
    highlight = false,
}: {
    axis: VariantAxis;
    chosen: number | undefined;
    view: AxisView;
    /** The choices above that narrow this axis, in words ("colour Grey"). */
    within: string;
    onChoose?: (termId: number | undefined) => void;
    /** The crossed-out term the shopper asked about, and how to get it. */
    asked?: number;
    ways?: AxisWay[];
    highlight?: boolean;
}) {
    const t = useTranslations("bazaar.pdp");
    const swatches = axis.displayType === "color_swatch" && axis.terms.some((term) => term.color);
    const chosenLabel = axis.terms.find((term) => term.id === chosen)?.label;
    const { allowed, buyable } = view;
    /** Whether another choice above would bring the term back (otherwise it is simply sold out). */
    const elsewhere = (termId: number) => within !== "" && buyable.has(termId);
    const missing = axis.terms.filter((term) => !allowed.has(term.id));
    const subject = missing.find((term) => term.id === asked) ?? (missing.length === 1 ? missing[0] : undefined);
    const strong = (chunks: ReactNode) => <bdi className="font-bold text-foreground">{chunks}</bdi>;
    let note: ReactNode = null;
    if (subject) {
        note = elsewhere(subject.id)
            ? t.rich("missingIn", { term: subject.label, within, b: strong })
            : t.rich("soldOut", { term: subject.label, b: strong });
    } else if (missing.length > 0) {
        note = missing.some((term) => elsewhere(term.id)) ? t.rich("crossedIn", { within, b: strong }) : t("crossedSoldOut");
    }
    return (
        <fieldset
            data-asked={asked !== undefined || undefined}
            className={cn(
                "scroll-mt-32 scroll-mb-40 -mx-3 -my-2.5 rounded-card px-3 py-2.5 transition-[background-color,box-shadow] duration-300 ease-out motion-reduce:transition-none",
                highlight &&
                    "bg-accent-soft/55 shadow-[inset_0_0_0_1.5px_var(--color-accent),0_0_0_4px_color-mix(in_oklab,var(--color-accent)_14%,transparent)]",
            )}
        >
            <legend className="float-start mb-2.5 w-full text-body font-bold text-foreground">
                {axis.name}
                {chosenLabel ? (
                    <span className="font-medium text-muted-foreground">
                        {t("axisSeparator")}
                        <bdi className="text-foreground">{chosenLabel}</bdi>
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
                    const crossed = !allowed.has(term.id);
                    let label: string | undefined;
                    if (crossed) {
                        label = elsewhere(term.id)
                            ? t("missingTerm", { term: term.label, within })
                            : t("soldOutTerm", { term: term.label });
                    }
                    const toggle = onChoose ? () => onChoose(active ? undefined : term.id) : undefined;
                    if (swatches && term.color) {
                        return (
                            <button
                                key={term.id}
                                type="button"
                                aria-pressed={active}
                                aria-label={label ?? term.label}
                                title={label ?? term.label}
                                onClick={toggle}
                                className={cn(
                                    "relative grid size-11 place-items-center rounded-full border-2 transition-colors",
                                    FOCUS_RING,
                                    active ? "border-accent" : "border-transparent hover:border-border-strong",
                                    crossed && "opacity-45",
                                )}
                            >
                                <span
                                    aria-hidden="true"
                                    className="grid size-8 place-items-center rounded-full border border-border-strong"
                                    style={{ backgroundColor: term.color }}
                                >
                                    {active ? <SwatchCheck color={term.color} /> : null}
                                </span>
                                {crossed ? (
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
                            title={label}
                            aria-label={label}
                            onClick={toggle}
                            className={cn(
                                "inline-flex h-10 min-w-12 items-center justify-center gap-1.5 rounded-control border px-3.5 text-body font-medium transition-colors",
                                FOCUS_RING,
                                active
                                    ? "border-accent bg-accent-soft font-bold text-accent-ink"
                                    : "border-border-strong bg-surface text-foreground hover:border-foreground/40",
                                crossed && "border-border bg-muted text-muted-foreground line-through",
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
            <AxisNote>
                {note ? (
                    <>
                        <span>{note}</span>
                        {subject?.id === asked
                            ? ways.map((way) => (
                                  <button
                                      key={way.termId}
                                      type="button"
                                      onClick={way.onChoose}
                                      className={cn(
                                          "inline-flex h-8 items-center gap-1.5 rounded-control border border-border-strong bg-surface px-2.5 font-bold text-accent-ink transition-colors hover:border-accent",
                                          FOCUS_RING,
                                      )}
                                  >
                                      {way.color ? (
                                          <span
                                              aria-hidden="true"
                                              className="size-3.5 rounded-full border border-border-strong"
                                              style={{ backgroundColor: way.color }}
                                          />
                                      ) : null}
                                      {t("switchTo", { choice: way.label })}
                                  </button>
                              ))
                            : null}
                    </>
                ) : null}
            </AxisNote>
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

/** Chosen terms with their axis' name, for a sentence ("colour Grey"). */
export function choiceWords(axes: VariantAxis[], attributeIds: number[], chosen: (attributeId: number) => number | undefined) {
    return attributeIds
        .flatMap((id) => {
            const axis = axes.find((other) => other.attribute_id === id);
            const term = axis?.terms.find((other) => other.id === chosen(id));
            return axis && term ? `${axis.name} ${term.label}` : [];
        })
        .join("، ");
}
