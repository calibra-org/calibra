/**
 * Tier-4 taxonomy assignment: one field, one picker and one pure model for categories, brands,
 * tags and customer tags everywhere in the admin. See `README.md`.
 */
export { BrandField, type CatalogTaxonomyFieldProps, CategoryField, TagField } from "./kind-fields";
export { TaxonomyChip, type TaxonomyChipProps } from "./taxonomy-chip";
export { TaxonomyField, type TaxonomyFieldCommon, type TaxonomyFieldProps } from "./taxonomy-field";
export * from "./taxonomy-model";
export { TaxonomyPicker, type TaxonomyPickerProps } from "./taxonomy-picker";
export {
    type TaxonomyKindCopy,
    type TaxonomySheetKind,
    type TaxonomySource,
    useBrandSource,
    useCategorySource,
    useTagSource,
} from "./taxonomy-sources";
