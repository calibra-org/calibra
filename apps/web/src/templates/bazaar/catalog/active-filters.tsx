"use client";

import { useTranslations } from "next-intl";

import { cn } from "#/templates/bazaar/lib/cn";

import { activeFilterChips, draftChanges, type FilterChip } from "../lib/filter-model";
import { Chip } from "../ui/chip";
import { FOCUS_RING } from "../ui/styles";

import { useAmountLabel } from "./filter-fields";
import { useListing } from "./listing-context";
import { priceChipText } from "./price-text";

/**
 * The applied filters as removable chips (×), plus "clear all" when there are several. Renders
 * nothing without filters, so it never reserves empty space.
 */
export function ActiveFilters({ className }: { className?: string }) {
    const t = useTranslations("bazaar.catalog");
    const { params, fixed, facets, currency, navigate } = useListing();
    const amount = useAmountLabel(currency);
    const chips = activeFilterChips(params, facets, fixed);
    if (chips.length === 0) return null;

    const label = (chip: FilterChip): string => {
        if (chip.key === "brand") return chip.label;
        if (chip.key === "attr") return `${chip.name}: ${chip.label}`;
        if (chip.key === "price") return priceChipText(chip, amount, t);
        return t(`chips.${chip.key}`);
    };

    return (
        <ul aria-label={t("activeFilters")} className={cn("flex flex-wrap items-center gap-2", className)}>
            {chips.map((chip) => {
                const text = label(chip);
                return (
                    <li key={chip.key}>
                        <Chip
                            active
                            trailing="close"
                            aria-pressed={undefined}
                            aria-label={t("removeFilter", { label: text })}
                            onClick={() => navigate(chip.remove)}
                        >
                            <bdi>{text}</bdi>
                        </Chip>
                    </li>
                );
            })}
            {chips.length > 1 ? (
                <li>
                    <button
                        type="button"
                        onClick={() => navigate(draftChanges({}, fixed))}
                        className={cn(
                            "rounded-control px-2 py-1 text-body-sm font-bold text-accent-ink hover:underline",
                            FOCUS_RING,
                        )}
                    >
                        {t("clearAll")}
                    </button>
                </li>
            ) : null}
        </ul>
    );
}
