import {
    checkPlainText,
    type FallbackRule,
    hasAnyText,
    type LocalizedValue,
    missingLocales,
    shownText,
    type TextLocale,
    textIn,
    withText,
} from "@calibra/composer";

/**
 * The localized field's rules (pure, tested in `model.test.ts`): what the field shows for the
 * editor's content language, whether a draft may be written and what it writes, and the
 * missing-translation state. `useLocalizedText` and the translations view are thin React layers
 * over these, so every localized input in the editor behaves the same.
 */

/** How a localized text is checked and stored. */
export interface LocalizedRule {
    maxLength: number;
    multiline?: boolean;
    /** Line breaks allowed in a multiline text (default 4). */
    maxNewlines?: number;
    /** At least one language must have text (a column title, a slide's alt text). */
    required?: boolean;
    /** `label`: a link label (optional per language, falls back both ways). Default `localized`. */
    shape?: "localized" | "label";
    /** An extra rule on top of the plain-text one (returns an `issues.*` code). */
    check?: (text: string) => string | null;
}

export interface LocalizedProblem {
    /** An `composer.editor.issues.*` key. */
    code: string;
    params?: Record<string, string | number>;
}

export type DraftResult = { ok: true; value: LocalizedValue | null; changed: boolean } | { ok: false; problem: LocalizedProblem };

const fallbackOf = (rule: Pick<LocalizedRule, "shape">): FallbackRule => (rule.shape === "label" ? "label" : "setting");

/** Same text in every language (the order of keys does not matter). */
export function sameLocalized(a: LocalizedValue | null | undefined, b: LocalizedValue | null | undefined): boolean {
    return textIn(a, "fa") === textIn(b, "fa") && textIn(a, "en") === textIn(b, "en");
}

/**
 * A draft typed in `locale`, judged: the plain-text rule (the server applies the same), the extra
 * rule, then "required" (the whole value would be empty). On success, the value to store and
 * whether it differs from `value`.
 */
export function judgeDraft(
    value: LocalizedValue | null | undefined,
    locale: TextLocale,
    draft: string,
    rule: LocalizedRule,
): DraftResult {
    const checked = checkPlainText(draft, {
        maxLength: rule.maxLength,
        multiline: rule.multiline,
        maxNewlines: rule.maxNewlines ?? 4,
    });
    if (!checked.ok) return { ok: false, problem: { code: checked.code, params: { max: rule.maxLength, ...checked.params } } };
    const extra = rule.check?.(draft.trim()) ?? null;
    if (extra) return { ok: false, problem: { code: extra, params: { max: rule.maxLength } } };
    const next = withText(value, locale, checked.value, rule.shape ?? "localized");
    if (rule.required && next === null) return { ok: false, problem: { code: "text_required" } };
    return { ok: true, value: next, changed: !sameLocalized(next, value) };
}

/** What a localized field knows about its value in the content language. */
export interface LocalizedStatus {
    /** The text the field holds in this language (`""` when none). */
    own: string;
    /** No text in this language while another language has some. */
    missing: boolean;
    /** What a shopper browsing in this language sees (`null`: nothing of this value). */
    shown: string | null;
    /** Other served languages this value has no text in (while it has text somewhere). */
    untranslated: TextLocale[];
}

export function localizedStatus(
    value: LocalizedValue | null | undefined,
    locale: TextLocale,
    locales: readonly TextLocale[],
    rule: Pick<LocalizedRule, "shape"> = {},
): LocalizedStatus {
    const own = textIn(value, locale);
    const missing = own === "" && hasAnyText(value);
    return {
        own,
        missing,
        shown: shownText(value, locale, fallbackOf(rule)),
        untranslated: missingLocales(value, locales).filter((other) => other !== locale),
    };
}

/** The writing direction of a content language. */
export const dirOf = (locale: TextLocale): "rtl" | "ltr" => (locale === "fa" ? "rtl" : "ltr");

/** Characters, as the shopper's eye counts them (code points, like the validator's length rule). */
export const lengthOf = (text: string): number => [...text].length;
