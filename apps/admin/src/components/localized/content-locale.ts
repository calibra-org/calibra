/**
 * Localized shop content in the admin (`apps/admin/docs/localized-content.md`). A shop writes its
 * content in one MAIN language and may translate it into others; every other language falls back
 * to the main one. Admin forms edit ONE language at a time, the editing locale, and must never
 * disturb the text stored for the others.
 *
 * These are the pure rules. The React side (the editing-locale context and the inputs) lives next
 * to this file.
 */

/**
 * A content language code (`fa`, `en`, later `ar`, `de`, …). Deliberately a plain string: the set
 * of languages a shop translates into is data, not a compile-time union.
 */
export type ContentLocale = string;

/**
 * One piece of localized text keyed by language: `{ fa: "…", en: "…" }`. A missing key, `null`
 * and `""` all mean "not written in that language" (it falls back to the main language).
 */
export type LocalizedText = Readonly<Record<ContentLocale, string | null | undefined>>;

/**
 * The main language a shop gets when nothing says otherwise. The tenant row carries
 * `primary_locale`; the admin API does not expose it yet, so the editing-locale context starts
 * here. Read the main language through `useEditingLocale()`, never by comparing against `"fa"`.
 */
export const DEFAULT_MAIN_LOCALE: ContentLocale = "fa";

/** Right-to-left scripts among the languages a shop could write in. */
const RTL_LOCALES: ReadonlySet<string> = new Set(["fa", "ar", "he", "ur", "ps", "ckb", "ku", "sd", "yi", "dv"]);

/** `rtl` / `ltr` for a content language (by its base subtag, so `fa-IR` is `rtl`). */
export function contentDirection(locale: ContentLocale): "rtl" | "ltr" {
    return RTL_LOCALES.has(locale.toLowerCase().split("-")[0] ?? "") ? "rtl" : "ltr";
}

/** The text stored for `locale`, or `""` when that language has none (no fallback: this is what an input shows). */
export function readLocalized(value: LocalizedText | null | undefined, locale: ContentLocale): string {
    const text = value?.[locale];
    return typeof text === "string" ? text : "";
}

/**
 * `value` with `locale`'s text replaced and every other language left exactly as it was. The one way
 * a form writes localized text.
 */
export function writeLocalized(value: LocalizedText | null | undefined, locale: ContentLocale, text: string): LocalizedText {
    return { ...value, [locale]: text };
}

/**
 * The text a reader sees in `locale`: its own text, else the main language's, else the first
 * language that has any. `""` when nothing is written at all. Lists, tables, headers and pickers
 * use this with the main language.
 */
export function displayLocalized(
    value: LocalizedText | null | undefined,
    locale: ContentLocale,
    mainLocale: ContentLocale = DEFAULT_MAIN_LOCALE,
): string {
    const own = readLocalized(value, locale).trim();
    if (own !== "") return own;
    const main = readLocalized(value, mainLocale).trim();
    if (main !== "") return main;
    for (const text of Object.values(value ?? {})) {
        if (typeof text === "string" && text.trim() !== "") return text.trim();
    }
    return "";
}

/**
 * Collects one field of an API `translations` array into a {@link LocalizedText}:
 * `fromTranslations([{ locale: "fa", name: "کفش" }, { locale: "en", name: "Shoes" }], "name")`
 * is `{ fa: "کفش", en: "Shoes" }`. Every stored language is kept, so a save can leave them alone.
 */
export function fromTranslations<Row extends { locale: string }, Key extends keyof Row>(
    rows: readonly Row[] | null | undefined,
    field: Key,
): Record<ContentLocale, string> {
    const out: Record<ContentLocale, string> = {};
    for (const row of rows ?? []) {
        const text = row[field];
        out[row.locale] = typeof text === "string" ? text : "";
    }
    return out;
}

/**
 * THE SAVE RULE: the part of a localized value a save may send, which is the editing language's text
 * and nothing else. `{ [locale]: text }`, or `{}` when unchanged from `saved` (pass it to send only
 * what changed). Other languages are never sent, so a save can't null, empty or overwrite them.
 */
export function localizedPatch(
    next: LocalizedText | null | undefined,
    locale: ContentLocale,
    saved?: LocalizedText | null,
): Record<ContentLocale, string> {
    const text = readLocalized(next, locale);
    if (saved !== undefined && text === readLocalized(saved, locale)) return {};
    return { [locale]: text };
}

/** An empty localized value for a new record: only the editing language has a key. */
export function emptyLocalized(locale: ContentLocale): LocalizedText {
    return { [locale]: "" };
}
