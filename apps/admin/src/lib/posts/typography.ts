import { toEnglishDigits, toPersianDigits } from "@raayti/shared/digits";

/**
 * The Persian typography fixer for blog posts, as pure string rules (no editor import): the
 * ProseMirror side (`components/ui/rich-text/post/typography-fix.ts`) hands it the text runs of one
 * paragraph and writes the answer back, keeping each run's marks.
 *
 * Two levels:
 * - `paste`: the low-risk rules run on every paste from outside the editor: Arabic `ي` / `ى` / `ك`
 *   become Persian `ی` / `ک`, Arabic-Indic digits become Persian digits, and ASCII digits become
 *   Persian digits in Persian text (see {@link FA_DIGIT_CONTEXT}).
 * - `full`: those plus the on-demand rules: no space before punctuation after Persian text, `,` /
 *   `;` / `?` after Persian text become `،` / `؛` / `؟`, `"…"` around Persian text becomes `«…»`,
 *   a zero-width non-joiner after `می` / `نمی` and before the plural and comparative suffixes
 *   (`ها`, `های`, `تر`, `ترین`, …) instead of a space, and repeated spaces collapse to one.
 *
 * A run marked `locked` (inline code, link text) is never changed, though its text still counts as
 * context for its neighbours. Every applied fix counts once, so the editor can say how many it made.
 */
export type TypographyLevel = "paste" | "full";

/** One stretch of text that carries the same marks. */
export interface TypographyRun {
    text: string;
    /** Never rewritten (inline code, a link's text, a line break's stand-in). */
    locked?: boolean;
}

export interface TypographyResult {
    /** The new text of every run, in order (a run may become empty). */
    texts: string[];
    /** How many fixes were applied. */
    count: number;
}

/** A Persian (Arabic-script) letter; digits, punctuation, diacritics and tatweel are not. */
const FA = "[\\u0621-\\u063A\\u0641-\\u064A\\u0671-\\u06D3\\u06D5\\u06EE\\u06EF\\u06FA-\\u06FC\\u06FF]";
const LATIN = "[A-Za-z\\u00C0-\\u024F]";
const FA_LETTER = new RegExp(FA);
const LATIN_LETTER = new RegExp(LATIN);
const ZWNJ = "‌";

/** The suffixes written after a zero-width non-joiner, never after a space. */
const SUFFIXES = ["ها", "های", "هایی", "هایم", "هایت", "هایش", "هایمان", "هایتان", "هایشان", "تر", "ترین"];

/** One replacement in the joined text: `[start, end)` becomes `text`. */
interface Edit {
    start: number;
    end: number;
    text: string;
}

/** A rule finds groups of edits; a group is applied whole (or not at all) and counts as one fix. */
type Rule = (text: string) => Edit[][];

function each(pattern: RegExp, toGroup: (match: RegExpExecArray) => Edit[] | null): Rule {
    return (text) => {
        const groups: Edit[][] = [];
        for (const match of text.matchAll(pattern)) {
            const group = toGroup(match as RegExpExecArray);
            if (group !== null && group.length > 0) groups.push(group);
        }
        return groups;
    };
}

/** Replaces a whole match. */
function replaceWith(pattern: RegExp, text: (match: string) => string): Rule {
    return each(pattern, (match) => [{ start: match.index, end: match.index + match[0].length, text: text(match[0]) }]);
}

/** The letter class of the nearest letter at or before `from` (stepping by `step`), or `null` at the edge. */
function nearestScript(text: string, from: number, step: 1 | -1): "fa" | "latin" | null {
    for (let index = from; index >= 0 && index < text.length; index += step) {
        const char = text[index]!;
        if (FA_LETTER.test(char)) return "fa";
        if (LATIN_LETTER.test(char)) return "latin";
    }
    return null;
}

/**
 * Whether ASCII digits at `[start, end)` sit in Persian text: they touch no Latin letter, and the
 * nearest letter before them (or, at the start of the text, after them) is Persian. So
 * `قیمت 120 هزار` changes and `iPhone 17` / `MP3` / a bare `2024` do not.
 */
function FA_DIGIT_CONTEXT(text: string, start: number, end: number): boolean {
    const before = text[start - 1];
    const after = text[end];
    if ((before !== undefined && LATIN_LETTER.test(before)) || (after !== undefined && LATIN_LETTER.test(after))) return false;
    const behind = nearestScript(text, start - 1, -1);
    return (behind ?? nearestScript(text, end, 1)) === "fa";
}

const LOW_RISK_RULES: readonly Rule[] = [
    replaceWith(/[يى]/g, () => "ی"),
    replaceWith(/ك/g, () => "ک"),
    replaceWith(/[٠-٩]+/g, (digits) => toPersianDigits(toEnglishDigits(digits))),
    each(/[0-9]+/g, (match) => {
        const end = match.index + match[0].length;
        return FA_DIGIT_CONTEXT(match.input, match.index, end)
            ? [{ start: match.index, end, text: toPersianDigits(match[0]) }]
            : null;
    }),
];

const FULL_RULES: readonly Rule[] = [
    replaceWith(new RegExp(`(?<=${FA}) +(?=[،؛؟!.:,;?])`, "g"), () => ""),
    replaceWith(new RegExp(`(?<=${FA}),(?= *${FA})`, "g"), () => "،"),
    replaceWith(new RegExp(`(?<=${FA});`, "g"), () => "؛"),
    replaceWith(new RegExp(`(?<=${FA})\\?`, "g"), () => "؟"),
    each(/"([^"\n]*)"|“([^”\n]*)”/g, (match) => {
        const inner = match[1] ?? match[2] ?? "";
        if (!FA_LETTER.test(inner)) return null;
        const close = match.index + match[0].length - 1;
        return [
            { start: match.index, end: match.index + 1, text: "«" },
            { start: close, end: close + 1, text: "»" },
        ];
    }),
    each(new RegExp(`(?<![\\p{L}\\u200C])(?:ن?می) (?=${FA})`, "gu"), (match) => {
        const space = match.index + match[0].length - 1;
        return [{ start: space, end: space + 1, text: ZWNJ }];
    }),
    each(new RegExp(`(?<=${FA}) (?:${SUFFIXES.join("|")})(?![\\p{L}\\u200C])`, "gu"), (match) => [
        { start: match.index, end: match.index + 1, text: ZWNJ },
    ]),
    replaceWith(/ {2,}/g, () => " "),
];

/** One UTF-16 unit of the joined text and the run it belongs to. */
interface Cell {
    char: string;
    run: number;
}

/**
 * Applies `rule` to the joined text, skipping any group that would touch a locked run. New text
 * belongs to the run of the first unit it replaces, so marks follow the text they replace.
 */
function applyRule(cells: Cell[], locked: readonly boolean[], rule: Rule): number {
    const text = cells.map((cell) => cell.char).join("");
    const groups = rule(text).filter((group) =>
        group.every((edit) => cells.slice(edit.start, edit.end).every((cell) => !locked[cell.run])),
    );
    const edits = groups.flat().sort((a, b) => b.start - a.start);
    for (const edit of edits) {
        const run = cells[edit.start]!.run;
        cells.splice(edit.start, edit.end - edit.start, ...Array.from(edit.text, (char) => ({ char, run })));
    }
    return groups.length;
}

/**
 * Fixes the typography of one paragraph's runs. Rules see the whole paragraph (so `"…"` pairs and
 * digit context reach across bold or linked words) but only rewrite unlocked runs.
 */
export function fixTypographyRuns(runs: readonly TypographyRun[], level: TypographyLevel): TypographyResult {
    const locked = runs.map((run) => run.locked === true);
    const cells: Cell[] = runs.flatMap((run, index) => Array.from(run.text.split(""), (char) => ({ char, run: index })));
    const rules = level === "full" ? [...LOW_RISK_RULES, ...FULL_RULES] : LOW_RISK_RULES;
    let count = 0;
    for (const rule of rules) count += applyRule(cells, locked, rule);
    const texts = runs.map(() => "");
    for (const cell of cells) texts[cell.run] += cell.char;
    return { texts, count };
}

/** {@link fixTypographyRuns} for a single piece of plain text. */
export function fixTypography(text: string, level: TypographyLevel): { text: string; count: number } {
    const { texts, count } = fixTypographyRuns([{ text }], level);
    return { text: texts[0]!, count };
}
