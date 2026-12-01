import { coerceLink, type LinkLabel, MAX_LINK_LABEL } from "@calibra/links";

import { type FieldDefinition, TEXT_LIMITS } from "./fields";
import type { LocalizedText, MessageKey, TextLocale } from "./types";

/**
 * The Composer's multi-language rules (pure). A localized text is stored as one value per locale
 * (`LocalizedText`, or a link's `LinkLabel`); the editor edits ONE locale at a time and keeps the
 * other languages in a dedicated translations view. These helpers are the single place that knows:
 *
 * - which locales a text can carry and which one is primary ({@link TEXT_LOCALES}, {@link PRIMARY_TEXT_LOCALE});
 * - what a shopper sees in a locale when that locale's text is missing ({@link shownText}: the
 *   storefront's own fallback rule);
 * - how one locale is written back into a stored value ({@link withText});
 * - which texts of a section are translatable, where they live and what limits they carry
 *   ({@link translatableTexts}, {@link applyText}), and which ones miss a language
 *   ({@link missingLocales}).
 */

/** Every locale a shop's text can carry, primary first. */
export const TEXT_LOCALES: readonly TextLocale[] = ["fa", "en"];

/** The shop's main language: the one shoppers fall back to. */
export const PRIMARY_TEXT_LOCALE: TextLocale = "fa";

export function isTextLocale(value: unknown): value is TextLocale {
    return typeof value === "string" && (TEXT_LOCALES as readonly string[]).includes(value);
}

/** A stored localized value: a setting's `LocalizedText` or a link's optional-per-locale label. */
export type LocalizedValue = Partial<Record<TextLocale, string>>;

/**
 * How a value falls back when a locale is empty:
 * - `setting` (section texts, slides, columns): a secondary locale shows the primary text; the
 *   primary locale shows nothing of its own (the template's default copy, or the item is hidden).
 * - `label` (a link's label override): each locale falls back to the other, then the target's name.
 */
export type FallbackRule = "setting" | "label";

/** The text a value carries in exactly `locale` (trimmed; `""` when it has none). */
export function textIn(value: LocalizedValue | null | undefined, locale: TextLocale): string {
    const raw = value?.[locale];
    return typeof raw === "string" ? raw.trim() : "";
}

/** Whether a value carries any text in any locale. */
export function hasAnyText(value: LocalizedValue | null | undefined): boolean {
    return TEXT_LOCALES.some((locale) => textIn(value, locale) !== "");
}

/**
 * What a shopper browsing in `locale` sees for this value, following the storefront's fallback
 * rule (`settingText` / `labelOf`), or `null` when the value itself shows nothing there.
 */
export function shownText(
    value: LocalizedValue | null | undefined,
    locale: TextLocale,
    rule: FallbackRule = "setting",
): string | null {
    const own = textIn(value, locale);
    if (own) return own;
    if (rule === "label") {
        for (const other of TEXT_LOCALES) {
            const text = textIn(value, other);
            if (text) return text;
        }
        return null;
    }
    if (locale === PRIMARY_TEXT_LOCALE) return null;
    return textIn(value, PRIMARY_TEXT_LOCALE) || null;
}

/**
 * The value with `locale` replaced by `raw` (trimmed). Empty locales are dropped, except a
 * `LocalizedText`'s `fa`, which the stored shape always carries (`""` when only another locale has
 * text). `null` when no locale has text left.
 */
export function withText(
    value: LocalizedValue | null | undefined,
    locale: TextLocale,
    raw: string,
    shape: "localized" | "label" = "localized",
): LocalizedValue | null {
    const next: LocalizedValue = {};
    for (const key of TEXT_LOCALES) {
        const text = key === locale ? raw.trim() : textIn(value, key);
        if (text) next[key] = text;
    }
    if (!hasAnyText(next)) return null;
    if (shape === "localized") return { fa: next.fa ?? "", ...(next.en ? { en: next.en } : {}) } as LocalizedText;
    return next;
}

/** The locales (of `locales`) a value has no text in, while it has text in another one. */
export function missingLocales(
    value: LocalizedValue | null | undefined,
    locales: readonly TextLocale[] = TEXT_LOCALES,
): TextLocale[] {
    if (!hasAnyText(value)) return [];
    return locales.filter((locale) => textIn(value, locale) === "");
}

/** What a translatable text is, so the editor can name it ("Slide 2 · Title"). */
export type TranslatablePart =
    | "text"
    | "slide_alt"
    | "slide_title"
    | "slide_subtitle"
    | "slide_cta"
    | "item_title"
    | "item_body"
    | "column_title"
    | "link_label"
    | "faq_question"
    | "faq_answer";

/** One translatable text of a section's settings. */
export interface TranslatableText {
    /** Stable within the section (`<field>:<path>`), for React keys and focus. */
    key: string;
    /** The setting it belongs to. */
    field: string;
    /** That setting's label. */
    fieldLabel: MessageKey;
    part: TranslatablePart;
    /** Where the value sits under `settings[field]` (`[]` for a plain text setting). */
    path: (string | number)[];
    /** 0-based position of the slide / item / column it belongs to. */
    index?: number;
    /** 0-based position of the link within its column. */
    linkIndex?: number;
    /** The parent's own name (a column's title) for "Column «Help» · Link 2". */
    parentName?: LocalizedValue | null;
    value: LocalizedValue | null;
    /** `label`: optional per locale, falls back both ways (see {@link FallbackRule}). */
    shape: "localized" | "label";
    maxLength: number;
    multiline: boolean;
    maxNewlines: number;
    /** At least one locale must have text. */
    required: boolean;
}

const asText = (raw: unknown): LocalizedValue | null =>
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as LocalizedValue) : null;

const SLIDE_PARTS = [
    ["title", "slide_title", TEXT_LIMITS.slideTitle],
    ["subtitle", "slide_subtitle", TEXT_LIMITS.slideSubtitle],
    ["cta", "slide_cta", TEXT_LIMITS.slideCta],
] as const;

/** Item text caps of the `icon_items` kind (the validator's). */
export const ICON_ITEM_LIMITS = { title: 60, body: 120 } as const;

/**
 * Every translatable text of one section's settings, in form order: plain `text` / `textarea`
 * settings, each slide's alt text and copy, each promise's title and line, each footer column's
 * title and each link label override (labels only when one is set: without one, the link shows its
 * target's own name, which is already per language), and each FAQ item's question and answer. Texts
 * of an automatic column are left out (the shop never shows them).
 */
export function translatableTexts(fields: readonly FieldDefinition[], settings: Record<string, unknown>): TranslatableText[] {
    const out: TranslatableText[] = [];
    const base = (field: FieldDefinition) => ({ field: field.key, fieldLabel: field.label });
    for (const field of fields) {
        if (field.hidden) continue;
        const raw = settings[field.key];
        switch (field.kind) {
            case "text":
            case "textarea": {
                const multiline = field.kind === "textarea";
                const long = field.kind === "textarea" && field.long === true;
                let cap: number = TEXT_LIMITS.text;
                if (multiline) cap = long ? TEXT_LIMITS.paragraph : TEXT_LIMITS.textarea;
                out.push({
                    ...base(field),
                    key: field.key,
                    part: "text",
                    path: [],
                    value: asText(raw),
                    shape: "localized",
                    maxLength: Math.min(field.maxLength, cap),
                    multiline,
                    maxNewlines: long ? 8 : 4,
                    required: field.required === true,
                });
                break;
            }
            case "slides": {
                if (!Array.isArray(raw)) break;
                raw.forEach((slide: Record<string, unknown>, index) => {
                    if (!slide || typeof slide !== "object") return;
                    const common = { ...base(field), index, shape: "localized" as const, multiline: false, maxNewlines: 0 };
                    out.push({
                        ...common,
                        key: `${field.key}:${index}:alt`,
                        part: "slide_alt",
                        path: [index, "alt"],
                        value: asText(slide.alt),
                        maxLength: TEXT_LIMITS.slideAlt,
                        required: true,
                    });
                    for (const [key, part, max] of SLIDE_PARTS) {
                        if (!field.fields.includes(key)) continue;
                        out.push({
                            ...common,
                            key: `${field.key}:${index}:${key}`,
                            part,
                            path: [index, key],
                            value: asText(slide[key]),
                            maxLength: max,
                            required: false,
                        });
                    }
                });
                break;
            }
            case "icon_items": {
                if (!Array.isArray(raw)) break;
                raw.forEach((item: Record<string, unknown>, index) => {
                    if (!item || typeof item !== "object") return;
                    const common = { ...base(field), index, shape: "localized" as const, multiline: false, maxNewlines: 0 };
                    out.push({
                        ...common,
                        key: `${field.key}:${index}:title`,
                        part: "item_title",
                        path: [index, "title"],
                        value: asText(item.title),
                        maxLength: ICON_ITEM_LIMITS.title,
                        required: true,
                    });
                    out.push({
                        ...common,
                        key: `${field.key}:${index}:body`,
                        part: "item_body",
                        path: [index, "body"],
                        value: asText(item.body),
                        maxLength: ICON_ITEM_LIMITS.body,
                        required: false,
                    });
                });
                break;
            }
            case "link_columns": {
                if (!Array.isArray(raw)) break;
                raw.forEach((column: Record<string, unknown>, index) => {
                    if (!column || typeof column !== "object") return;
                    const title = asText(column.title);
                    out.push({
                        ...base(field),
                        key: `${field.key}:${index}:title`,
                        part: "column_title",
                        path: [index, "title"],
                        index,
                        value: title,
                        shape: "localized",
                        maxLength: TEXT_LIMITS.columnTitle,
                        multiline: false,
                        maxNewlines: 0,
                        required: true,
                    });
                    if (column.source === "top_categories" || !Array.isArray(column.links)) return;
                    column.links.forEach((item: { link?: unknown } | null, linkIndex: number) => {
                        const coerced = coerceLink(item?.link);
                        const label: LinkLabel | null | undefined = coerced.ok ? coerced.link?.label : null;
                        if (!label || !hasAnyText(label)) return;
                        out.push({
                            ...base(field),
                            key: `${field.key}:${index}:${linkIndex}:label`,
                            part: "link_label",
                            path: [index, "links", linkIndex, "link", "label"],
                            index,
                            linkIndex,
                            parentName: title,
                            value: label,
                            shape: "label",
                            maxLength: MAX_LINK_LABEL,
                            multiline: false,
                            maxNewlines: 0,
                            required: false,
                        });
                    });
                });
                break;
            }
            case "faq_items": {
                if (!Array.isArray(raw)) break;
                const answerNewlines = Math.min(field.maxAnswerNewlines, TEXT_LIMITS.faqAnswerNewlines);
                raw.forEach((item: Record<string, unknown>, index) => {
                    if (!item || typeof item !== "object") return;
                    const common = { ...base(field), index, shape: "localized" as const, required: false };
                    out.push({
                        ...common,
                        key: `${field.key}:${index}:q`,
                        part: "faq_question",
                        path: [index, "q"],
                        value: asText(item.q),
                        maxLength: TEXT_LIMITS.faqQuestion,
                        multiline: false,
                        maxNewlines: 0,
                    });
                    out.push({
                        ...common,
                        key: `${field.key}:${index}:a`,
                        part: "faq_answer",
                        path: [index, "a"],
                        value: asText(item.a),
                        maxLength: TEXT_LIMITS.faqAnswer,
                        multiline: true,
                        maxNewlines: answerNewlines,
                    });
                });
                break;
            }
            default:
                break;
        }
    }
    return out;
}

/** An immutable write at `path`; a `null` value removes an object key (an optional text cleared). */
function setIn(target: unknown, path: readonly (string | number)[], value: unknown): unknown {
    if (path.length === 0) return value;
    const [head, ...rest] = path;
    if (Array.isArray(target) && typeof head === "number") {
        const copy = [...target];
        copy[head] = setIn(copy[head], rest, value);
        return copy;
    }
    const record = target && typeof target === "object" ? { ...(target as Record<string, unknown>) } : {};
    const key = String(head);
    const next = setIn(record[key], rest, value);
    if (next === null && rest.length === 0) delete record[key];
    else record[key] = next;
    return record;
}

/**
 * The new value of `settings[text.field]` with `text`'s locale replaced by `raw` (the same write
 * the settings form makes). A text cleared in every locale is removed (a plain text setting becomes
 * `null`); the caller refuses that for a required text before writing.
 */
export function applyText(
    settings: Record<string, unknown>,
    text: Pick<TranslatableText, "field" | "path" | "shape">,
    locale: TextLocale,
    raw: string,
): unknown {
    const current = text.path.reduce<unknown>(
        (node, step) => (node && typeof node === "object" ? (node as Record<string | number, unknown>)[step] : undefined),
        settings[text.field],
    );
    const next = withText(asText(current), locale, raw, text.shape);
    return setIn(settings[text.field], text.path, next);
}

/** How many of `texts` miss at least one of `locales`. */
export function countMissing(texts: readonly TranslatableText[], locales: readonly TextLocale[] = TEXT_LOCALES): number {
    return texts.filter((text) => missingLocales(text.value, locales).length > 0).length;
}
