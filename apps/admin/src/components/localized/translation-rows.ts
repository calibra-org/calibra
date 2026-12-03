import { fromTranslations } from "#/components/localized/content-locale";
import type { LocalizedString } from "#/lib/types";

/** The `translations` a taxonomy row carries on the admin variant (`forAdmin`). */
export interface TranslationRows {
    translations?: ReadonlyArray<{
        locale?: string;
        name?: string | null;
        slug?: string | null;
        description?: string | null;
    }>;
}

/**
 * `row` with its `locale` translation patched (added when missing), for an optimistic cache
 * update after a one-language save. Every other language's translation is left as it was.
 */
export function withTranslation<Row extends TranslationRows>(
    row: Row,
    locale: string,
    fields: { name?: string; slug?: string; description?: string | null },
): Row {
    const translations = [...(row.translations ?? [])];
    const index = translations.findIndex((translation) => translation.locale === locale);
    const current = index === -1 ? { locale } : translations[index];
    const next = { ...current, ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) };
    if (index === -1) translations.push(next);
    else translations[index] = next;
    return { ...row, translations };
}

/**
 * One text field of a taxonomy row as `{ fa, en, …every stored language }`, read from the row's
 * own translations so each language holds its own text (`docs/localized-content.md`). A language
 * the row has no translation for is `""`. Only a row without any translations (an older payload)
 * falls back to the string the API resolved for the request, under every language.
 */
export function localizedRowText(
    row: TranslationRows,
    field: "name" | "slug" | "description",
    resolved: string | null | undefined,
): LocalizedString {
    const rows = (row.translations ?? []).filter(
        (translation): translation is { locale: string } & typeof translation => typeof translation.locale === "string",
    );
    if (rows.length === 0) {
        const safe = typeof resolved === "string" ? resolved : "";
        return { fa: safe, en: safe };
    }
    return { fa: "", en: "", ...fromTranslations(rows, field) } as LocalizedString;
}
