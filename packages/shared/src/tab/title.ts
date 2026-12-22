import { directionFor, type Locale } from "../i18n";

/** Starts every right-to-left title, so one that begins with a Latin name still reads (and is cut) from the right. */
export const RLM = "\u200F";
const FSI = "\u2068";
const PDI = "\u2069";

/** Unsaved work: a dot before the page's name, as editors draw it. */
export const UNSAVED_LEAD = "●";

/** Between the parts of a title: `lead · page · owner`. */
export const TITLE_SEPARATOR = " · ";

/** Only the bidi controls: a half-space (U+200C) is part of a Persian word and stays. */
const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
/** ASCII whitespace, which `document.title` collapses when it is read back. */
const SPACES = /[\t\n\f\r ]+/g;
const LATIN = /\p{Script=Latin}/u;
const ARABIC = /\p{Script=Arabic}/u;

/** The longest a record's name, a typed search and a shop's name get in a tab. */
export const TITLE_LIMITS = { name: 40, search: 24, owner: 24 } as const;

/** User text made safe for a title: one line, single spaces, none of its own direction controls. */
export function tidyTitleText(value: string): string {
    return value.replace(BIDI_CONTROLS, "").replace(SPACES, " ").trim();
}

function graphemes(value: string): string[] {
    if (typeof Intl.Segmenter !== "function") return Array.from(value);
    return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value), (part) => part.segment);
}

/** Cut to `max` characters, at a word's end when one is near, with an ellipsis. */
export function clipTitleText(value: string, max: number): string {
    const parts = graphemes(value);
    if (parts.length <= max) return value;
    const head = parts.slice(0, max - 1).join("");
    const space = head.lastIndexOf(" ");
    return `${(space > head.length / 2 ? head.slice(0, space) : head).trimEnd()}…`;
}

/**
 * A name, subject or code someone typed, ready to stand inside a title: tidied, clipped, its own `·`
 * softened (the separator is ours), and isolated when it carries the other script, so «iPhone 17»
 * keeps its order in a Persian title.
 */
export function titleValue(value: string, locale: Locale, max: number = TITLE_LIMITS.name): string {
    const text = clipTitleText(tidyTitleText(value).replaceAll("·", "-"), max);
    const foreign = directionFor(locale) === "rtl" ? LATIN : ARABIC;
    return foreign.test(text) ? `${FSI}${text}${PDI}` : text;
}

/** Join the parts that exist. */
export function titleParts(...parts: (string | null | undefined | false)[]): string {
    return parts.filter((part): part is string => typeof part === "string" && part !== "").join(TITLE_SEPARATOR);
}

/** The Next metadata template of an area: the page, then whose it is (the shop, the console, Raayti). */
export function titleTemplate(owner: string, locale: Locale): string {
    return `${start(locale)}%s${TITLE_SEPARATOR}${titleValue(owner, locale, TITLE_LIMITS.owner)}`;
}

/** A whole title that no template wraps. */
export function absoluteTitle(locale: Locale, ...parts: (string | null | undefined | false)[]): string {
    return `${start(locale)}${titleParts(...parts)}`;
}

function start(locale: Locale): string {
    return directionFor(locale) === "rtl" ? RLM : "";
}

/** What is put on top of the title the page rendered. */
export interface TitleOverlay {
    /** The page's part, once its record is known; null keeps what the server wrote. */
    page: string | null;
    /** The open view of a list; it follows the page's first part, so the noun always leads. */
    view?: string | null;
    /** A state worth a word: «آماده», «ذخیره نشد», «۴۰٪». */
    lead: string | null;
    /** What arrived while nobody was looking, already formatted. */
    count: string | null;
}

/**
 * The tab's text: `(count) lead · page · owner`. `base` is the title the server rendered; its last
 * part (the owner) is kept as it stands, so the shop's name has one source.
 */
export function composeTitle(base: string, { page, view, lead, count }: TitleOverlay): string {
    const direction = base.startsWith(RLM) ? RLM : "";
    let body = base.slice(direction.length);
    if (page !== null && page !== "") {
        const cut = body.lastIndexOf(TITLE_SEPARATOR);
        body = cut === -1 ? page : `${page}${body.slice(cut)}`;
    }
    if (view !== undefined && view !== null && view !== "") {
        const [first = "", ...rest] = body.split(TITLE_SEPARATOR);
        body = [`${first}: ${view}`, ...rest].join(TITLE_SEPARATOR);
    }
    /** The unsaved dot belongs to the name beside it; a worded lead is a part of its own. */
    const led = lead === UNSAVED_LEAD ? `${lead} ${body}` : titleParts(lead, body);
    return `${direction}${count === null ? "" : `(${count}) `}${led}`;
}
