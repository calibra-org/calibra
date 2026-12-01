import type { Locale } from "@calibra/shared/i18n";

type Catalog = Record<string, unknown>;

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

async function area(locale: Locale, name: string): Promise<Catalog> {
    return (await import(`../../../messages/composer/${locale}/${name}.json`)).default as Catalog;
}

export async function composerMessages(locale: Locale): Promise<Catalog> {
    const [common, editor, theme, links, datePicker, ...sections] = await Promise.all([
        area(locale, "common"),
        area(locale, "editor"),
        area(locale, "theme"),
        area(locale, "links"),
        area(locale, "date-picker"),
        ...SECTION_AREAS.map((name) => area(locale, name)),
    ]);
    return { ...common, editor, theme, links, datePicker, sections: Object.assign({}, ...sections) };
}
