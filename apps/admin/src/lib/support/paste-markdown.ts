import { LIGHT_LIST_MAX_DEPTH, safeHref } from "@raayti/shared/light-markdown";

import {
    fenceLang,
    type LightDocBlock,
    type LightDocItem,
    type LightDocList,
    type LightLine,
    type LightRun,
    linkifyRuns,
    normalizeLine,
} from "./light-doc";

/**
 * Pasted plain text → the support editor's document (`light-doc.ts`). Members write tickets with
 * an AI app and paste its answer: ChatGPT / Claude / Gemini "copy" buttons put Markdown in the
 * clipboard. This reads full Markdown and keeps what light markdown can hold (bold, lists, quotes,
 * code, links); the rest degrades without losing words: headings become bold lines, italic and
 * strike lose their markers, nested lists stay nested (three levels deep, deeper ones join the third), tables
 * become one list item per row ("**Header:** value · …"), rules disappear, `[text](url)` becomes
 * `text (url)`. Text from a code editor or a terminal becomes a code block, and text without any
 * Markdown is pasted as it is ({@link classifyPlainText}). Pure.
 */

export type PlainPasteKind = "markdown" | "code" | "plain";

const FENCE_OPEN = /^(\s*)(`{3,}|~{3,})\s*([^`]*)$/;
const ATX_HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const EMPTY_HEADING = /^\s{0,3}#{1,6}\s*$/;
const SETEXT_UNDERLINE = /^\s{0,3}(=+|-+)\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE_LINE = /^\s{0,3}>/;
const BULLET_ITEM = /^(\s*)([-*+•●▪◦‣])\s+(.*)$/;
const ORDERED_ITEM = /^(\s*)([0-9۰-۹٠-٩]{1,3})([.)])\s+(.*)$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const INLINE_SIGNAL =
    /\*\*[^\s*][^\n]*?\*\*|__[^\s_][^\n]*?__|`[^`\n]+`|\[[^\]\n]+\]\(\s*https?:\/\/[^)\s]+[^)]*\)|(?:^|\s)\*[^\s*][^*\n]*\*(?=\s|$|[.,:;!?،؛])|~~[^~\n]+~~/;
const CODE_LINE =
    /[;{}()[\],]\s*$|^\s*(?:\/\/|\/\*|#include|#!|import\s|export\s|const\s|let\s|var\s|function\s|def\s|class\s|return\b|public\s|private\s|if\s*\(|for\s*\(|while\s*\(|else\b|<\/?[a-z][\w-]*[\s>/]|at\s+\S+\s+\(.+:\d+:\d+\)|SELECT\s|INSERT\s|UPDATE\s|\$\s)/;

/** Persian / Arabic-Indic digits → ASCII. */
function asciiDigits(value: string): string {
    return value
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** CRLF, tabs, no-break spaces, private-use and control characters (the tokenizer's own range included). */
export function normalizePasteText(text: string): string {
    return (
        text
            .replace(/^\uFEFF/, "")
            .replace(/\r\n?/g, "\n")
            .replace(/\t/g, "    ")
            .replace(/\u00a0/g, " ")
            // oxlint-disable-next-line no-control-regex -- stray control characters and private-use code points never belong in a ticket
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uE000-\uF8FF]/g, "")
    );
}

function indentOf(line: string): number {
    return /^\s*/.exec(line)![0].length;
}

function isListLine(line: string): boolean {
    return BULLET_ITEM.test(line) || ORDERED_ITEM.test(line);
}

function isTableRow(line: string): boolean {
    return line.includes("|") && line.trim() !== "";
}

/**
 * What a plain-text paste is.
 *
 * - `markdown`: a fence, a heading, a table, a list or quote line, or inline Markdown (`**bold**`,
 *   `` `code` ``, `[text](https://…)`, `*italic*`, `~~strike~~`). Read with {@link markdownToLightDoc}.
 * - `code`: three or more lines, no fence / heading / table, and most lines look like code (end in
 *   `;` `{` `}` `)` `,`, start with a keyword, a tag, a comment or a stack frame) or are indented.
 *   Becomes one code block, untouched.
 * - `plain`: everything else (prose, a single line, `2 * 3`), pasted as it is with URLs linked.
 */
export function classifyPlainText(raw: string): PlainPasteKind {
    const lines = normalizePasteText(raw).split("\n");
    const filled = lines.filter((line) => line.trim() !== "");
    if (filled.length === 0) return "plain";
    let strong = false;
    let blockSignals = 0;
    let codeLines = 0;
    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index]!;
        if (line.trim() === "") continue;
        if (FENCE_OPEN.test(line) || ATX_HEADING.test(line)) strong = true;
        else if (isTableRow(line) && TABLE_SEPARATOR.test(lines[index + 1] ?? "") && (lines[index + 1] ?? "").includes("-"))
            strong = true;
        if (isListLine(line) || QUOTE_LINE.test(line)) blockSignals += 1;
        else if (CODE_LINE.test(line) || (indentOf(line) >= 2 && !isListLine(line))) codeLines += 1;
    }
    if (strong) return "markdown";
    if (filled.length >= 3 && codeLines / filled.length >= 0.6) return "code";
    if (blockSignals > 0) return "markdown";
    return filled.some((line) => INLINE_SIGNAL.test(line)) ? "markdown" : "plain";
}

/** Plain text that is not Markdown: paragraphs on blank lines, lines as breaks, URLs linked. */
export function plainTextToLightDoc(raw: string): LightDocBlock[] {
    const blocks: LightDocBlock[] = [];
    for (const chunk of normalizePasteText(raw).split(/\n\s*\n/)) {
        const lines = chunk
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line !== "");
        if (lines.length > 0) blocks.push({ type: "paragraph", lines: lines.map((line) => linkifyRuns(line)) });
    }
    return blocks;
}

/** A whole paste as one code block (from a code editor, a terminal, a log). */
export function codeToLightDoc(raw: string, lang: string | null = null): LightDocBlock[] {
    const text = normalizePasteText(raw)
        .replace(/^\s*\n/, "")
        .replace(/\s+$/, "");
    return text === "" ? [] : [{ type: "code", lang: fenceLang(lang), text }];
}

/* -------------------------------------------------------------------------------------------- */
/* Inline Markdown                                                                               */
/* -------------------------------------------------------------------------------------------- */

const TOKEN_BASE = 0xe000;
const ESCAPABLE = "\\`*_{}[]()#+-.!|~<>";

/**
 * Inline Markdown → runs. Code spans, escapes, images and links are lifted out first as
 * private-use tokens (so stars inside them are never read as bold), then `***x***` / `**x**` /
 * `__x__` become bold, italic and strike lose their markers, and the tokens come back as code /
 * link / literal runs. `forceBold` makes every run but code bold (a heading).
 */
export function inlineMarkdownRuns(source: string, forceBold = false): LightRun[] {
    const tokens: LightRun[][] = [];
    const token = (runs: LightRun[]) => {
        tokens.push(runs);
        return String.fromCharCode(TOKEN_BASE + tokens.length - 1);
    };
    let text = source.replace(/<br\s*\/?>/gi, " ");

    text = text.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_match, _ticks: string, body: string) => {
        const inner = /^ .* $/.test(body) && body.trim() !== "" ? body.slice(1, -1) : body;
        return token(inner.includes("`") ? [{ text: inner }] : [{ text: inner, code: true }]);
    });
    text = text.replace(/\\([\\`*_{}[\]()#+\-.!|~<>])/g, (_match, char: string) =>
        ESCAPABLE.includes(char) ? token([{ text: char }]) : char,
    );
    text = text.replace(
        /!\[([^\]]*)\]\(\s*<?((?:[^()\s<>]|\([^()\s]*\))+)>?(?:\s+["'][^)]*["'])?\s*\)/g,
        (_match, alt: string, url: string) => {
            const href = safeHref(url);
            const label = stripMarkers(alt).trim();
            if (!href) return label;
            return token(label === "" ? [{ text: href, href }] : [{ text: `${label} ` }, { text: href, href }]);
        },
    );
    text = text.replace(
        /\[([^\]\n]+)\]\(\s*<?((?:[^()\s<>]|\([^()\s]*\))+)>?(?:\s+["'][^)]*["'])?\s*\)/g,
        (match, label: string, url: string) => {
            const href = safeHref(url);
            const words = stripMarkers(label);
            if (!href) return words;
            return token([{ text: words, href }]);
        },
    );
    text = text.replace(/<(https?:\/\/[^>\s]+)>/gi, (match, url: string) => {
        const href = safeHref(url);
        return href ? token([{ text: url, href }]) : match;
    });

    const runs: LightRun[] = [];
    const emit = (segment: string, bold: boolean) => {
        const plain = stripMarkers(segment);
        let cursor = 0;
        for (let index = 0; index < plain.length; index += 1) {
            const code = plain.charCodeAt(index) - TOKEN_BASE;
            if (code < 0 || code >= tokens.length) continue;
            if (index > cursor) runs.push(...linkifyRuns(plain.slice(cursor, index), bold));
            for (const run of tokens[code]!) runs.push(bold && !run.code ? { ...run, bold: true } : run);
            cursor = index + 1;
        }
        if (cursor < plain.length) runs.push(...linkifyRuns(plain.slice(cursor), bold));
    };

    const BOLD =
        /\*\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*\*|\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*|(?<![\p{L}\p{N}_])__(?=\S)([\s\S]+?)(?<=\S)__(?![\p{L}\p{N}_])/gu;
    let cursor = 0;
    for (const match of text.matchAll(BOLD)) {
        const start = match.index;
        if (start > cursor) emit(text.slice(cursor, start), forceBold);
        emit(match[1] ?? match[2] ?? match[3] ?? "", true);
        cursor = start + match[0].length;
    }
    if (cursor < text.length) emit(text.slice(cursor), forceBold);
    return normalizeLine(runs);
}

/** Italic and strike markers out, the words kept: `*x*`, `_x_`, `~~x~~` (never `2*3*4` or `snake_case_name`). */
function stripMarkers(text: string): string {
    return text
        .replace(/~~(?=\S)([^~]+?)(?<=\S)~~/g, "$1")
        .replace(/\*\*(?=\S)([^*]+?)(?<=\S)\*\*/g, "$1")
        .replace(/(?<![\p{L}\p{N}*\\])\*(?=[^\s*])([^*\n]+?)(?<=[^\s*])\*(?![\p{L}\p{N}*])/gu, "$1")
        .replace(/(?<![\p{L}\p{N}_\\])_(?=[^\s_])([^_\n]+?)(?<=[^\s_])_(?![\p{L}\p{N}_])/gu, "$1");
}

/* -------------------------------------------------------------------------------------------- */
/* Blocks                                                                                        */
/* -------------------------------------------------------------------------------------------- */

interface OpenList {
    ordered: boolean;
    start: number;
    /** The marker column of the list's first item. */
    indent: number;
    items: OpenItem[];
}

interface OpenItem {
    lines: LightLine[];
    list: OpenList | null;
}

function closeList(list: OpenList): LightDocList {
    return {
        ordered: list.ordered,
        start: list.start,
        items: list.items.map((item) => (item.list ? { lines: item.lines, list: closeList(item.list) } : { lines: item.lines })),
    };
}

function tableCells(line: string): string[] {
    let row = line.trim();
    if (row.startsWith("|")) row = row.slice(1);
    if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
    return row.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, "|").trim());
}

/** A table → one list item per body row: `**Header:** value · …` (a header-only table: one bold line). */
function tableToBlock(header: string[], rows: string[][]): LightDocBlock {
    const headerRuns = header.map((cell) => inlineMarkdownRuns(cell));
    const body = rows.filter((row) => row.some((cell) => cell !== ""));
    if (body.length === 0) {
        const line: LightLine = [];
        headerRuns.forEach((runs, index) => {
            if (index > 0) line.push({ text: " · " });
            line.push(...runs.map((run) => (run.code ? run : { ...run, bold: true })));
        });
        return { type: "paragraph", lines: [line] };
    }
    const items = body.map((row): LightDocItem => {
        const line: LightLine = [];
        row.forEach((cell, index) => {
            if (cell === "") return;
            if (line.length > 0) line.push({ text: " · " });
            const label = headerRuns[index] ?? [];
            if (header.length > 1 && label.length > 0) {
                line.push(...label.map((run) => (run.code ? run : { ...run, bold: true })), { text: ": ", bold: true });
            }
            line.push(...inlineMarkdownRuns(cell));
        });
        return { lines: [normalizeLine(line)] };
    });
    return { type: "list", ordered: false, start: 1, items };
}

/** A line inside a quote: headings bold, list markers kept as text. */
function quoteLine(content: string): LightLine {
    const heading = ATX_HEADING.exec(content);
    if (heading) return inlineMarkdownRuns(heading[2]!, true);
    const bullet = BULLET_ITEM.exec(content);
    if (bullet) return [{ text: "• " }, ...inlineMarkdownRuns(bullet[3]!)];
    const ordered = ORDERED_ITEM.exec(content);
    if (ordered) return [{ text: `${asciiDigits(ordered[2]!)}. ` }, ...inlineMarkdownRuns(ordered[4]!)];
    return inlineMarkdownRuns(content.trim());
}

/** Full Markdown (CommonMark + GFM tables, as AI apps write it) → the editor's document. */
export function markdownToLightDoc(raw: string): LightDocBlock[] {
    const lines = normalizePasteText(raw).split("\n");
    const blocks: LightDocBlock[] = [];
    let paragraph: string[] = [];
    /** The open lists, outermost first. */
    let stack: OpenList[] = [];
    let blankBefore = false;

    const flushParagraph = () => {
        if (paragraph.length > 0) blocks.push({ type: "paragraph", lines: paragraph.map((line) => inlineMarkdownRuns(line)) });
        paragraph = [];
    };
    const flushList = () => {
        const root = stack[0];
        if (root && root.items.length > 0) blocks.push({ type: "list", ...closeList(root) });
        stack = [];
    };
    const flushAll = () => {
        flushParagraph();
        flushList();
    };
    const top = (): OpenList | null => stack[stack.length - 1] ?? null;
    const lastItem = (list: OpenList): OpenItem | null => list.items[list.items.length - 1] ?? null;

    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index]!;

        const fence = FENCE_OPEN.exec(line);
        if (fence) {
            const indent = fence[1]!.length;
            const marker = fence[2]!;
            const body: string[] = [];
            let end = index + 1;
            const close = new RegExp(`^\\s*${marker[0] === "`" ? "`" : "~"}{${marker.length},}\\s*$`);
            while (end < lines.length && !close.test(lines[end]!)) {
                body.push(lines[end]!.replace(new RegExp(`^ {0,${indent}}`), ""));
                end += 1;
            }
            flushAll();
            blocks.push({ type: "code", lang: fenceLang(fence[3]), text: body.join("\n").replace(/\s+$/, "") });
            index = end;
            blankBefore = false;
            continue;
        }

        if (line.trim() === "") {
            flushParagraph();
            blankBefore = true;
            continue;
        }

        const heading = ATX_HEADING.exec(line);
        if (EMPTY_HEADING.test(line)) {
            flushAll();
            blankBefore = false;
            continue;
        }
        if (heading) {
            flushAll();
            if (heading[2]!.trim() !== "") blocks.push({ type: "paragraph", lines: [inlineMarkdownRuns(heading[2]!, true)] });
            blankBefore = false;
            continue;
        }

        if (paragraph.length > 0 && SETEXT_UNDERLINE.test(line) && !blankBefore) {
            const text = paragraph.join(" ");
            paragraph = [];
            blocks.push({ type: "paragraph", lines: [inlineMarkdownRuns(text, true)] });
            continue;
        }

        if (RULE.test(line)) {
            flushAll();
            blankBefore = false;
            continue;
        }

        if (QUOTE_LINE.test(line)) {
            flushAll();
            const quoted: LightLine[] = [];
            let end = index;
            while (end < lines.length && QUOTE_LINE.test(lines[end]!)) {
                const content = lines[end]!.replace(/^\s{0,3}(?:>\s?)+/, "");
                quoted.push(content.trim() === "" ? [] : quoteLine(content));
                end += 1;
            }
            while (quoted.length > 0 && quoted[0]!.length === 0) quoted.shift();
            while (quoted.length > 0 && quoted[quoted.length - 1]!.length === 0) quoted.pop();
            if (quoted.length > 0) blocks.push({ type: "quote", lines: quoted });
            index = end - 1;
            blankBefore = false;
            continue;
        }

        if (isTableRow(line) && TABLE_SEPARATOR.test(lines[index + 1] ?? "") && (lines[index + 1] ?? "").includes("-")) {
            flushAll();
            const header = tableCells(line);
            const rows: string[][] = [];
            let end = index + 2;
            while (end < lines.length && isTableRow(lines[end]!)) {
                rows.push(tableCells(lines[end]!));
                end += 1;
            }
            blocks.push(tableToBlock(header, rows));
            index = end - 1;
            blankBefore = false;
            continue;
        }

        const bullet = BULLET_ITEM.exec(line);
        const ordered = bullet ? null : ORDERED_ITEM.exec(line);
        if (bullet || ordered) {
            const indent = (bullet ?? ordered)![1]!.length;
            const content = bullet ? bullet[3]! : ordered![4]!;
            const isOrdered = ordered !== null;
            const start = isOrdered ? Number(asciiDigits(ordered![2]!)) : 1;
            flushParagraph();
            while (stack.length > 1 && indent < top()!.indent) stack.pop();
            const current = top();
            const parent = current ? lastItem(current) : null;
            if (current && parent && indent >= current.indent + 2) {
                if (stack.length < LIGHT_LIST_MAX_DEPTH) {
                    parent.list ??= { ordered: isOrdered, start, indent, items: [] };
                    stack.push(parent.list);
                }
            } else if (!current || (stack.length === 1 && current.ordered !== isOrdered)) {
                flushList();
                stack = [{ ordered: isOrdered, start, indent, items: [] }];
            }
            top()!.items.push({ lines: [inlineMarkdownRuns(content)], list: null });
            blankBefore = false;
            continue;
        }

        const open = top();
        if (open && lastItem(open) && (indentOf(line) > stack[0]!.indent || !blankBefore)) {
            const width = indentOf(line);
            while (stack.length > 1 && width < top()!.indent + 2) stack.pop();
            lastItem(top()!)!.lines.push(inlineMarkdownRuns(line.trim()));
            blankBefore = false;
            continue;
        }

        flushList();
        paragraph.push(line.trim());
        blankBefore = false;
    }
    flushAll();
    return blocks.filter((block) => block.type !== "paragraph" || block.lines.some((line) => line.length > 0));
}

/** Runs → their text, for tests and the plain-text length checks. */
export function runsText(runs: readonly LightRun[]): string {
    return runs.map((run) => run.text).join("");
}
