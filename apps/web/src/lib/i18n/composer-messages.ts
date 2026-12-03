import type { Locale } from "@raayti/shared/i18n";

import { type Catalog, composerArea } from "./catalogs";

/**
 * The Composer's copy (`messages/composer/<locale>/<area>.json`), one file per builder so parallel
 * work never edits the same JSON. Assembled under `composer.*` to match the package's message keys:
 * `common.json` holds `pages` / `zones` / `fields` / `options` / `reasons` / `hints`; `editor.json`
 * is `composer.editor`, `theme.json` is `composer.theme`, `links.json` (the link picker) is
 * `composer.links`, `date-picker.json` (the date-time field) is `composer.datePicker`; the section
 * labels of every family (`sections-*.json`, `banners.json`) merge into `composer.sections`.
 *
 * Loaded only for the editor and for the canvas frame (edit mode), never for shoppers.
 */
const SECTION_AREAS = [
    "sections-home",
    "sections-product",
    "sections-listing",
    "sections-footer",
    "sections-content",
    "banners",
] as const;

export function composerMessages(locale: Locale): Catalog {
    return {
        ...composerArea(locale, "common"),
        editor: composerArea(locale, "editor"),
        theme: composerArea(locale, "theme"),
        links: composerArea(locale, "links"),
        datePicker: composerArea(locale, "date-picker"),
        sections: Object.assign({}, ...SECTION_AREAS.map((name) => composerArea(locale, name))),
    };
}
