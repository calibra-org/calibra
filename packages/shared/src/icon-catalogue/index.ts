/**
 * The icon picker's headless layer: catalogue building, Persian-aware search, the grid layout with
 * its scroll-spy and keyboard rules, and the recently-used list. No React, no data: the generated
 * lucide catalogue is `@raayti/shared/icon-catalogue/data` (heavy; load it lazily). The admin's
 * `IconPicker` / `IconField` (`apps/admin/src/components/icon-picker`) draw on it; a storefront
 * editor can build its own UI on the same rules.
 */
export * from "./catalogue";
export * from "./grid-model";
export * from "./recent";
export * from "./search";
