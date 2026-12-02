import { defineTypeIndicators } from "#/components/ui/data-grid/cells/type-indicators";
import { Truck } from "#/icons";

/**
 * The shipping methods' one type indicator (CELLS.md kind 4): the free-shipping method changes how
 * the row reads (nothing to charge), so it carries the success tint in place of a carrier logo.
 * Every other method shows its carrier's logo instead of a circle.
 */
export const SHIPPING_METHOD_TYPE_INDICATOR = defineTypeIndicators<"free_shipping">({
    free_shipping: { icon: Truck, tone: "success" },
});
