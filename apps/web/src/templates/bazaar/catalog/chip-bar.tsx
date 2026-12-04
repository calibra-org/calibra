"use client";

import { ArrowDownWideNarrow, SlidersHorizontal } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { localDigits } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { activeFilterChips, activeFilterCount, type FilterChip, TOGGLE_KEYS, TOGGLE_ON } from "../lib/filter-model";
import { Chip } from "../ui/chip";

import { effectiveSort } from "./design-settings";
import { attributeValueLabel, useAmountLabel } from "./filter-fields";
import { type FacetScreen, FilterSheet } from "./filter-panel";
import { useListing } from "./listing-context";
import { sortKey, SortSheet } from "./sort-control";

/** How many attribute facets get their own chip in the mobile bar (the rest live in the sheet). */
const ATTRIBUTE_CHIPS = 2;

/**
 * The mobile chip bar, sticky under the header: Sort (opens the sort sheet), Filter with the active
 * count (opens the filter sheet), the quick toggles (discounted / available) that apply on tap, and
 * a chip per facet (price, brand, the first attributes) that opens the filter sheet straight on that
 * facet, showing its applied value. Scrolls sideways; hidden from `lg` (the sidebar takes over).
 */
export function ChipBar({ className, trailing }: { className?: string; trailing?: ReactNode }) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const { params, fixed, facets, currency, navigate, defaultSort } = useListing();
    const amount = useAmountLabel(currency);
    const [sortOpen, setSortOpen] = useState(false);
    const [filterOpen, setFilterOpen] = useState(false);
    const [screen, setScreen] = useState<FacetScreen | null>(null);
    const count = activeFilterCount(params, fixed);
    const sort = effectiveSort(params, defaultSort);
    const price = activeFilterChips(params, facets, fixed).find((chip) => chip.key === "price");

    const openSheet = (target: FacetScreen | null) => {
        setScreen(target);
        setFilterOpen(true);
    };

    return (
        <div
            className={cn(
                "sticky top-(--sticky-top) z-sticky-bar -mx-4 border-b border-divider bg-surface/95 px-4 py-2 backdrop-blur-sm lg:hidden",
                className,
            )}
        >
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none">
                <Chip
                    iconStart={<ArrowDownWideNarrow aria-hidden="true" className="size-4" />}
                    active={sort !== null}
                    onClick={() => setSortOpen(true)}
                    aria-haspopup="dialog"
                    aria-pressed={undefined}
                >
                    {t(`sorts.${sortKey(sort)}`)}
                </Chip>
                <Chip
                    iconStart={<SlidersHorizontal aria-hidden="true" className="size-4" />}
                    active={count > 0}
                    onClick={() => openSheet(null)}
                    aria-haspopup="dialog"
                    aria-pressed={undefined}
                    aria-label={count > 0 ? t("filtersWithCount", { count }) : t("filters")}
                    trailing={
                        count > 0 ? (
                            <span className="grid h-5 min-w-5 place-items-center rounded-pill bg-accent px-1 text-caption font-bold text-accent-foreground tabular-nums">
                                {localDigits(count, locale)}
                            </span>
                        ) : undefined
                    }
                >
                    {t("filter")}
                </Chip>
                <span aria-hidden="true" className="my-1 w-px shrink-0 bg-divider" />
                {TOGGLE_KEYS.filter((key) => key !== "featured" && !(key in fixed)).map((key) => {
                    const on = Boolean(params[key]);
                    return (
                        <Chip key={key} active={on} onClick={() => navigate({ [key]: on ? null : TOGGLE_ON })}>
                            {t(`chips.${key}`)}
                        </Chip>
                    );
                })}
                <Chip
                    active={Boolean(price)}
                    trailing="chevron"
                    onClick={() => openSheet("price")}
                    aria-haspopup="dialog"
                    aria-pressed={undefined}
                >
                    {price ? priceChipText(price, amount, t) : t("price")}
                </Chip>
                {!("brand" in fixed) && facets.brands.length > 0 ? (
                    <Chip
                        active={Boolean(params.brand)}
                        trailing="chevron"
                        onClick={() => openSheet("brand")}
                        aria-haspopup="dialog"
                        aria-pressed={undefined}
                    >
                        {facets.brands.find((b) => b.value === params.brand)?.label ?? t("brand")}
                    </Chip>
                ) : null}
                {facets.attributes.slice(0, ATTRIBUTE_CHIPS).map((attribute) => {
                    const value = attributeValueLabel(attribute, params.attr);
                    return (
                        <Chip
                            key={attribute.code}
                            active={value !== null}
                            trailing="chevron"
                            onClick={() => openSheet(`attr:${attribute.code}`)}
                            aria-haspopup="dialog"
                            aria-pressed={undefined}
                        >
                            {value ?? attribute.name}
                        </Chip>
                    );
                })}
                {/* Late content (the personal shortcuts, W19) goes last: nothing before it moves when it lands. */}
                {trailing}
            </div>
            <SortSheet open={sortOpen} onOpenChange={setSortOpen} />
            <FilterSheet open={filterOpen} onOpenChange={setFilterOpen} initialScreen={screen} />
        </div>
    );
}

/** The words for a price chip (`from A to B`, `from A`, `up to B`). */
export function priceChipText(
    chip: Extract<FilterChip, { key: "price" }>,
    amount: (value: number) => string,
    t: ReturnType<typeof useTranslations<"bazaar.catalog">>,
): string {
    if (chip.min !== null && chip.max !== null) return t("priceRange", { min: amount(chip.min), max: amount(chip.max) });
    if (chip.min !== null) return t("priceAtLeast", { min: amount(chip.min) });
    return t("priceAtMost", { max: amount(chip.max ?? 0) });
}
