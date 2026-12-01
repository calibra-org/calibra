/**
 * Plain-text rules for every merchant-typed string in a design. Composer text is rendered as React
 * text nodes only, but it is still refused at the door when it looks like markup, carries control
 * characters, or carries bidi overrides (which can make a link or a price read differently than it
 * is stored).
 */

/**
 * `<` (or its fullwidth / small forms) followed, after optional spaces, by a letter, `!`, `/` or `?`:
 * a tag, comment, closing tag or processing instruction, including the `< img` and `＜script＞`
 * spellings.
 */
const HTML_LIKE = /[<\uFF1C\uFE64]\s*[A-Za-z!/?\uFF21-\uFF3A\uFF41-\uFF5A\uFF0F]/;

/** C0 and C1 controls except tab and newline (newline is checked per field). */
// oxlint-disable-next-line no-control-regex -- matching control characters is the point: they are refused in merchant text
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/;

/** Bidi embedding / override / isolate controls (LRE…RLO, LRI…PDI). ZWNJ / ZWJ stay allowed. */
const BIDI_OVERRIDE = new RegExp("[\u202A-\u202E\u2066-\u2069]");

/**
 * Invisible characters with no business in shop copy: the BOM / zero-width no-break space, the soft
 * hyphen, and the word joiner. Stripped (not refused), since they ride along on copy-paste.
 */
const INVISIBLE = /[\u00AD\u2060\uFEFF]/g;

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
    const unified = raw
        .replace(/\r\n?|[\u2028\u2029]/g, "\n")
        .replace(/\t/g, " ")
        .replace(INVISIBLE, "");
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

export type RichRunResult = { ok: true; value: string; length: number } | { ok: false; code: "text_html" | "text_control_chars" };

/**
 * Checks one run of rich text (a stretch of a paragraph with the same marks and link). The same
 * refusals as {@link checkPlainText} (markup-looking text, control and bidi-override characters)
 * but it **never trims, collapses spaces or touches the edges**: the spaces at a run's edges are
 * part of the sentence (`"Hello "` + bold `"world"`). A newline is refused (one paragraph is one
 * block); tabs become spaces and invisible characters are stripped. `length` counts code points.
 */
export function checkRichRun(raw: string): RichRunResult {
    if (HTML_LIKE.test(raw)) return { ok: false, code: "text_html" };
    if (BIDI_OVERRIDE.test(raw)) return { ok: false, code: "text_control_chars" };
    const value = raw.replace(/\t/g, " ").replace(INVISIBLE, "");
    if (CONTROL.test(value) || /[\n\r\u2028\u2029]/.test(value)) return { ok: false, code: "text_control_chars" };
    return { ok: true, value, length: [...value].length };
}
