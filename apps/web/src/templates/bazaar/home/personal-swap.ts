import type { CardProduct } from "#/lib/client/card-product";
import type { PersonalRecs } from "#/lib/client/use-personal-recs";

/**
 * Whether a personal widget replaces its public fallback, and with what (`docs/recommendations.md`
 * §6.8 rule 3, D9). Swap only when the shop's personal mode is live, the visitor is in the treatment
 * arm, the widget had enough evidence to be personal, and its list FILLS the fallback's slots; the
 * personal list is then cut to exactly the fallback's length, so the band keeps its size. Pure.
 */
export function personalSwap(
    data: PersonalRecs | null,
    key: PersonalRecs["widgets"][number]["key"],
    fill: number,
): { products: CardProduct[]; priceDrops: Set<number> } | null {
    if (!data?.active || data.variant !== "treatment" || fill <= 0) return null;
    const widget = data.widgets.find((entry) => entry.key === key);
    if (!widget?.personal) return null;
    const items = widget.items.filter((item) => item.product.on_sale).slice(0, fill);
    if (items.length < fill) return null;
    return {
        products: items.map((item) => item.product),
        priceDrops: new Set(items.filter((item) => item.reasons.includes("price_drop")).map((item) => item.product.id)),
    };
}
