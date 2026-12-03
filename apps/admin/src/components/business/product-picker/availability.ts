"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import type { PickerProduct, PickerVariation } from "#/lib/products/product-picker";

/**
 * Order lines cannot take what is sold out: a sold-out product (a variable one is sold out when
 * every version is) or a sold-out version, with «ناموجود» on the row. Backorders stay pickable.
 */
export function useOrderLineAvailability() {
    const t = useTranslations("ProductPicker.reasons");
    return useCallback(
        (product: PickerProduct, variation: PickerVariation | null) =>
            (variation ?? product).stock === "out_of_stock" ? t("outOfStock") : null,
        [t],
    );
}
