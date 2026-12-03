/**
 * The admin's one product picker (`ProductPicker`): select mode for a set of products (related,
 * coupons, deals, collections) and add mode for order lines (with versions). See `README.md`.
 */
export type { PickerProduct, PickerVariation, ProductPick } from "#/lib/products/product-picker";
export { useOrderLineAvailability } from "./availability";
export {
    ProductPicker,
    type ProductPickerAddProps,
    type ProductPickerProps,
    type ProductPickerSelectProps,
} from "./product-picker";
