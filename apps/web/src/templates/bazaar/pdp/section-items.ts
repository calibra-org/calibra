import type { SectionInstance } from "@raayti/composer";
import { useTranslations } from "next-intl";

import { pdpNavEntries } from "../composer/product/nav";
import { PDP_SECTIONS } from "../lib/pdp";

import type { SectionNavItem } from "./section-tabs";

/** The sticky tabs of a product, in the order of its details blocks. */
export function useSectionItems(
    sections: readonly SectionInstance[],
    has: { description: boolean; specs: boolean; reviews: number },
): SectionNavItem[] {
    const t = useTranslations("bazaar.pdp");
    const tp = useTranslations("product");
    const label = { intro: t("introduction"), specs: tp("specs"), reviews: tp("reviews") };
    return pdpNavEntries(sections, has).map((entry) => ({
        id: PDP_SECTIONS[entry.anchor],
        label: label[entry.anchor],
        hideOn: entry.hideOn,
        ...(entry.anchor === "reviews" ? { count: has.reviews } : {}),
    }));
}
