/**
 * Plain-text rules for every merchant-typed string in a design. Composer text is rendered as React
 * text nodes only, but it is still refused at the door when it looks like markup, carries control
 * characters, or carries bidi overrides (which can make a link or a price read differently than it
 * is stored).
 */

/** `<` followed by a letter, `!`, `/` or `?`: a tag, comment, closing tag or processing instruction. */
const HTML_LIKE = /<[A-Za-z!/?]/;

/** C0 and C1 controls except tab and newline (newline is checked per field). */
// oxlint-disable-next-line no-control-regex -- matching control characters is the point: they are refused in merchant text
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/;

/** Bidi embedding / override / isolate controls (LRE…RLO, LRI…PDI). ZWNJ / ZWJ stay allowed. */
const BIDI_OVERRIDE = new RegExp("[\u202A-\u202E\u2066-\u2069]");

export interface PlainTextRule {
    maxLength: number;
    /** Allow newlines (a `textarea`); at most `maxNewlines` of them. */
    multiline?: boolean;
    maxNewlines?: number;
}

export type PlainTextResult =
    | { ok: true; value: string }
    | { ok: false; code: "text_too_long" | "text_html" | "text_control_chars"; params?: Record<string, number> };

/**
 * Checks and canonicalizes one string: trims it, collapses runs of spaces (and of blank lines in a
 * multi-line field), then refuses HTML-like text, control or bidi-override characters, too many
 * lines, or more than `maxLength` characters (counted as code points, so Persian text with ZWNJ is
 * counted the way a person counts it).
 */
export function checkPlainText(raw: string, rule: PlainTextRule): PlainTextResult {
    if (HTML_LIKE.test(raw)) return { ok: false, code: "text_html" };
    if (BIDI_OVERRIDE.test(raw)) return { ok: false, code: "text_control_chars" };
    const unified = raw.replace(/\r\n?/g, "\n").replace(/\t/g, " ");
    if (CONTROL.test(unified)) return { ok: false, code: "text_control_chars" };
    if (!rule.multiline && unified.includes("\n")) return { ok: false, code: "text_control_chars" };
    const value = unified
        .split("\n")
        .map((line) => line.replace(/ {2,}/g, " ").trim())
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    const newlines = (value.match(/\n/g) ?? []).length;
    if (rule.multiline && newlines > (rule.maxNewlines ?? 4)) {
        return { ok: false, code: "text_control_chars", params: { max_newlines: rule.maxNewlines ?? 4 } };
    }
    if ([...value].length > rule.maxLength) return { ok: false, code: "text_too_long", params: { max: rule.maxLength } };
    return { ok: true, value };
}
