/**
 * One-language editing of localized shop content (`apps/admin/docs/localized-content.md`).
 */
export {
    type ContentLocale,
    contentDirection,
    DEFAULT_MAIN_LOCALE,
    displayLocalized,
    emptyLocalized,
    fromTranslations,
    type LocalizedText,
    localizedPatch,
    readLocalized,
    writeLocalized,
} from "./content-locale";
export { EditingLocaleProvider, type EditingLocaleValue, useEditingLocale } from "./editing-locale";
export { LocalizedInput, LocalizedTextarea, localizedName, useLocalizedControlProps } from "./localized-input";
