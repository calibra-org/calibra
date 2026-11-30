"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useMemo, useRef, useState } from "react";

import type { FilterKey } from "#/lib/catalog-query";
import { useDebouncedValue } from "#/lib/client/use-debounced-value";
import { useProductTotal } from "#/lib/client/use-infinite-products";
import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import {
    activeFilterCount,
    draftChanges,
    draftFromParams,
    type FilterDraft,
    listingQuery,
    openWithNewlyActive,
    parsePrice,
    TOGGLE_ON,
} from "../lib/filter-model";
import { useViewportFit } from "../lib/use-viewport-fit";
import { Accordion } from "../ui/accordion";
import { Button } from "../ui/button";
import { ChevronBack, ChevronForward } from "../ui/layout";
import { Sheet } from "../ui/sheet";
import { FOCUS_RING } from "../ui/styles";

import { AttributeFilter, attributeValueLabel, BrandFilter, PriceFilter, ToggleFilters, useAmountLabel } from "./filter-fields";
import { useListing } from "./listing-context";

/** A facet the mobile sheet can drill into (and the chip bar can open directly). */
export type FacetScreen = "price" | "brand" | `attr:${string}`;

/** The price filter's applied value in words, or `null`. */
function usePriceSummary(): (min: string | undefined, max: string | undefined) => string | null {
    const t = useTranslations("bazaar.catalog");
    const { currency } = useListing();
    const amount = useAmountLabel(currency);
    return (min, max) => {
        const lo = parsePrice(min);
        const hi = parsePrice(max);
        if (lo !== null && hi !== null) return t("priceRange", { min: amount(lo), max: amount(hi) });
        if (lo !== null) return t("priceAtLeast", { min: amount(lo) });
        if (hi !== null) return t("priceAtMost", { max: amount(hi) });
        return null;
    };
}

/**
 * The desktop filter sidebar: toggle switches, then accordions for price, brand and each attribute,
 * each showing its applied value. Every change applies at once (the URL updates, the grid dims while
 * the new results stream in).
 *
 * Sticky under the header and never taller than the viewport below it (`useViewportFit`): the
 * "Filters" header stays pinned while the body scrolls on its own (thin scrollbar, edge shadows
 * while there is more, scroll contained so it never drags the page). Long facet lists collapse
 * behind "show more" instead of nesting a second scroller.
 */
export function FilterSidebar({ className }: { className?: string }) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const { params, fixed, facets, currency, navigate } = useListing();
    const panel = useRef<HTMLElement>(null);
    useViewportFit(panel);
    const priceSummary = usePriceSummary();
    const count = activeFilterCount(params, fixed);
    const set = (changes: Partial<Record<FilterKey, string | null>>) => navigate(changes);
    const brandLabel = facets.brands.find((b) => b.value === params.brand)?.label ?? null;

    const items = [
        {
            value: "price",
            title: t("price"),
            meta: priceSummary(params.min, params.max),
            content: (
                <PriceFilter
                    min={params.min}
                    max={params.max}
                    span={facets.price}
                    currency={currency}
                    onChange={(min, max) => set({ min: min ?? null, max: max ?? null })}
                />
            ),
        },
        ...(!("brand" in fixed) && facets.brands.length > 0
            ? [
                  {
                      value: "brand",
                      title: t("brand"),
                      meta: brandLabel,
                      content: (
                          <BrandFilter
                              value={params.brand}
                              brands={facets.brands}
                              onChange={(brand) => set({ brand: brand ?? null })}
                              compact
                          />
                      ),
                  },
              ]
            : []),
        ...facets.attributes.map((attribute) => ({
            value: `attr:${attribute.code}`,
            title: attribute.name,
            meta: attributeValueLabel(attribute, params.attr),
            content: (
                <AttributeFilter
                    attribute={attribute}
                    value={params.attr}
                    onChange={(attr) => set({ attr: attr ?? null })}
                    compact
                />
            ),
        })),
    ];
    /**
     * Open sections are this panel's own state: seeded once (the active filters' sections, else
     * price), then a section opens when its filter becomes active — derived during render, never
     * resetting what the shopper opened or closed.
     */
    const active = items.filter((item) => item.meta).map((item) => item.value);
    const activeKey = active.join("\n");
    const [openSections, setOpenSections] = useState<string[]>(() => (active.length > 0 ? active : ["price"]));
    const [seenActive, setSeenActive] = useState(activeKey);
    if (seenActive !== activeKey) {
        setSeenActive(activeKey);
        setOpenSections((current) => openWithNewlyActive(current, seenActive === "" ? [] : seenActive.split("\n"), active));
    }

    return (
        <aside
            ref={panel}
            aria-label={t("filters")}
            className={cn(
                "sticky top-[calc(var(--sticky-top)+1rem)] flex max-h-[calc(100dvh-var(--sticky-top)-2rem)] flex-col overflow-hidden rounded-banner border border-divider bg-surface transition-[top]",
                className,
            )}
        >
            <div className="flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-divider px-4">
                <h2 className="flex items-center gap-2 text-title-sm font-bold text-foreground">
                    {t("filters")}
                    {count > 0 ? (
                        <span className="grid h-5 min-w-5 place-items-center rounded-pill bg-accent px-1.5 text-caption font-bold text-accent-foreground tabular-nums">
                            {formatNumber(count, locale)}
                        </span>
                    ) : null}
                </h2>
                {count > 0 ? (
                    <button
                        type="button"
                        onClick={() => navigate(draftChanges({}, fixed))}
                        className={cn(
                            "-me-1 rounded-control px-1 py-1 text-body-sm font-bold text-accent-ink hover:underline",
                            FOCUS_RING,
                        )}
                    >
                        {t("removeFilters")}
                    </button>
                ) : null}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-2 scroll-shadow-y scrollbar-thin [scrollbar-gutter:stable]">
                <ToggleFilters
                    value={params}
                    fixed={fixed}
                    onToggle={(key, on) => set({ [key]: on ? TOGGLE_ON : null })}
                    className="border-b border-divider"
                />
                <Accordion items={items} value={openSections} onValueChange={setOpenSections} />
            </div>
        </aside>
    );
}

/** One drill-in row of the mobile sheet's root screen. */
function DrillRow({ label, value, onOpen }: { label: string; value: string | null; onOpen: () => void }) {
    return (
        <button
            type="button"
            onClick={onOpen}
            className={cn("flex min-h-14 w-full items-center gap-3 py-2 text-start", FOCUS_RING)}
        >
            <span className="min-w-0 flex-1">
                <span className="block text-body font-medium text-foreground">{label}</span>
                {value ? <span className="block truncate text-body-sm text-accent-ink">{value}</span> : null}
            </span>
            <ChevronForward className="text-muted-foreground" />
        </button>
    );
}

/**
 * The mobile filter sheet: a bottom sheet with detents (opens at full height, drags down to half to
 * peek at the results, flicks away) whose root lists the toggles and one drill-in row
 * per facet (price, brand, attributes) with its chosen value; a row opens that facet's own screen.
 * Edits stay in a local draft until "show N products" applies them — N is a live, debounced count
 * of what the draft would return. `initialScreen` opens straight onto a facet (the chip bar's price
 * and brand chips).
 */
export function FilterSheet({
    open,
    onOpenChange,
    initialScreen = null,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    initialScreen?: FacetScreen | null;
}) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const { params, fixed, facets, currency, total, navigate } = useListing();
    const priceSummary = usePriceSummary();
    const [draft, setDraft] = useState<FilterDraft>(() => draftFromParams(params, fixed));
    const [screen, setScreen] = useState<FacetScreen | null>(initialScreen);

    /** Every time the sheet opens it starts from the applied URL state (derived during render, not in an effect). */
    const [wasOpen, setWasOpen] = useState(open);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) {
            setDraft(draftFromParams(params, fixed));
            setScreen(initialScreen);
        }
    }

    const patch = (changes: FilterDraft) => setDraft((current) => ({ ...current, ...changes }));
    /** Debounce a string, not an object: a fresh object every render would restart the timer forever. */
    const draftKey = useDebouncedValue(
        JSON.stringify(listingQuery(draft, fixed, { q: params.q, category: params.category })),
        300,
    );
    const draftQuery = useMemo(() => JSON.parse(draftKey) as Record<string, string>, [draftKey]);
    const dirty = JSON.stringify(draftFromParams(params, fixed)) !== JSON.stringify(draft);
    const probed = useProductTotal(draftQuery, open && dirty);
    const count = dirty ? probed : total;
    const draftCount = activeFilterCount(draft, fixed);

    const apply = () => {
        navigate(draftChanges(draft, fixed));
        onOpenChange(false);
    };

    const attribute = screen?.startsWith("attr:") ? facets.attributes.find((a) => `attr:${a.code}` === screen) : undefined;
    let title: string = t("filters");
    let body: ReactNode;
    if (screen === "price") {
        title = t("price");
        body = (
            <PriceFilter
                min={draft.min}
                max={draft.max}
                span={facets.price}
                currency={currency}
                onChange={(min, max) => patch({ min, max })}
            />
        );
    } else if (screen === "brand") {
        title = t("brand");
        body = <BrandFilter value={draft.brand} brands={facets.brands} onChange={(brand) => patch({ brand })} />;
    } else if (attribute) {
        title = attribute.name;
        body = <AttributeFilter attribute={attribute} value={draft.attr} onChange={(attr) => patch({ attr })} />;
    } else {
        body = (
            <div className="divide-y divide-divider">
                <ToggleFilters value={draft} fixed={fixed} onToggle={(key, on) => patch({ [key]: on ? TOGGLE_ON : undefined })} />
                <DrillRow label={t("price")} value={priceSummary(draft.min, draft.max)} onOpen={() => setScreen("price")} />
                {!("brand" in fixed) && facets.brands.length > 0 ? (
                    <DrillRow
                        label={t("brand")}
                        value={facets.brands.find((b) => b.value === draft.brand)?.label ?? null}
                        onOpen={() => setScreen("brand")}
                    />
                ) : null}
                {facets.attributes.map((a) => (
                    <DrillRow
                        key={a.code}
                        label={a.name}
                        value={attributeValueLabel(a, draft.attr)}
                        onOpen={() => setScreen(`attr:${a.code}`)}
                    />
                ))}
            </div>
        );
    }

    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            side="bottom"
            detent="full"
            title={title}
            headerEnd={
                screen ? (
                    <Button variant="ghost" size="sm" onClick={() => setScreen(null)} iconStart={<ChevronBack />}>
                        {t("filters")}
                    </Button>
                ) : null
            }
            bodyClassName="py-2"
            footer={
                <div className="flex items-center gap-3">
                    <Button block size="lg" onClick={apply} className="flex-1">
                        {count === null
                            ? t("showResultsPending")
                            : t("showResults", { count, formatted: formatNumber(count, locale) })}
                    </Button>
                    {draftCount > 0 ? (
                        <Button variant="ghost" size="lg" onClick={() => setDraft({})} className="text-accent-ink">
                            {t("removeFilters")}
                        </Button>
                    ) : null}
                </div>
            }
        >
            {body}
        </Sheet>
    );
}
