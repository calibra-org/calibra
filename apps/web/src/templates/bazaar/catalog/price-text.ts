import type { useTranslations } from "next-intl";

import type { FilterChip } from "../lib/filter-model";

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
