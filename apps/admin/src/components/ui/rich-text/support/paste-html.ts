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
} from "#/lib/support/light-doc";

import { cleanPastedHtmlWith } from "../core/paste";

/**
 * Pasted HTML → the support editor's document (`#/lib/support/light-doc`). A rendered chat answer
 * (ChatGPT, Claude, Gemini), a web page, Google Docs or Word: the core cleaner
 * (`core/paste.ts`, with `hints` for list starts and code languages) brings every dialect down to
 * plain structural tags, and this walks them into what light markdown can hold, the same way
 * pasted Markdown degrades (`#/lib/support/paste-markdown`): headings become bold lines, nested
 * lists stay nested (a list inside a quote becomes "• " lines), tables become one item per row, a code
 * block's own text is kept exactly (the chat's "Copy code" bar is not).
 */
export function htmlToLightDoc(html: string): LightDocBlock[] {
    const raw = new DOMParser().parseFromString(html, "text/html").body;
    liftCodeBlocks(raw);
    const cleaned = cleanPastedHtmlWith(raw.innerHTML, { hints: true });
    const body = new DOMParser().parseFromString(cleaned, "text/html").body;
    return walkBlocks(body).filter((block) => block.type !== "paragraph" || block.lines.some((line) => line.length > 0));
}

/**
 * Whether the clipboard's HTML says more than its text: a structural tag the walker reads. A page
 * that only wraps Markdown source in `<div>` / `<span>` lines (a raw file view, a terminal) is read
 * from the plain text instead.
 */
export function htmlHasStructure(html: string): boolean {
    return /<(p|h[1-6]|ul|ol|li|pre|code|strong|b|em|i|table|blockquote|a)[\s>]/i.test(html);
}

/**
 * Whether the paste comes from a code editor: VS Code's own clipboard type, or HTML that is one
 * monospace block with no prose tags (JetBrains, Xcode, Sublime, a terminal).
 */
export function isCodeEditorClipboard(types: readonly string[], html: string): boolean {
    if (types.includes("vscode-editor-data")) return true;
    if (html.trim() === "" || /<(p|h[1-6]|ul|ol|li|table|blockquote)[\s>]/i.test(html)) return false;
    return (
        /font-family:[^;"]*(monospace|consolas|menlo|monaco|courier|jetbrains|fira code|sf mono)/i.test(html) ||
        /^\s*(<meta[^>]*>\s*)?<pre[\s>]/i.test(html)
    );
}

/** A `<pre>`'s language: `language-x` / `lang-x` on it or its `<code>`, or `data-language`. */
function preLanguage(pre: Element): string | null {
    const code = pre.querySelector("code");
    for (const element of [code, pre]) {
        if (!element) continue;
        const data = element.getAttribute("data-language");
        if (data) return fenceLang(data);
        const match = /(?:^|\s)(?:language|lang)-([A-Za-z0-9_+-]+)/.exec(element.getAttribute("class") ?? "");
        if (match) return fenceLang(match[1]);
    }
    return null;
}

/**
 * Each `<pre>` becomes its code's text and language before cleaning: chat apps wrap the code in a
 * header ("bash", "Copy code") the cleaner would keep as text.
 */
function liftCodeBlocks(root: HTMLElement): void {
    for (const pre of Array.from(root.querySelectorAll("pre"))) {
        const code = pre.querySelector("code");
        const text = (code ?? pre).textContent ?? "";
        const lang = preLanguage(pre);
        pre.replaceChildren(pre.ownerDocument.createTextNode(text));
        for (const attribute of Array.from(pre.attributes)) pre.removeAttribute(attribute.name);
        if (lang) pre.setAttribute("data-language", lang);
    }
}

const LIST_TAGS = new Set(["UL", "OL"]);
const HEADINGS = new Set(["H1", "H2", "H3", "H4", "H5", "H6"]);

/** Collects lines of runs from inline content. */
class LineBuilder {
    lines: LightLine[] = [[]];

    push(run: LightRun): void {
        this.lines[this.lines.length - 1]!.push(run);
    }

    text(value: string, bold: boolean, href: string | null): void {
        /** HTML whitespace collapses to one space; `\s` never matches the ZWNJ Persian words need. */
        const collapsed = value.replace(/\s+/g, " ");
        if (collapsed === "") return;
        if (href) this.push(bold ? { text: collapsed, href, bold } : { text: collapsed, href });
        else for (const run of linkifyRuns(collapsed, bold)) this.push(run);
    }

    breakLine(): void {
        this.lines.push([]);
    }

    /** The lines, trimmed at their edges, empty ones dropped. */
    done(): LightLine[] {
        return this.lines.map(trimLine).filter((line) => line.length > 0);
    }
}

function trimLine(line: LightLine): LightLine {
    const runs = normalizeLine(line);
    if (runs.length === 0) return runs;
    const first = runs[0]!;
    if (!first.code) first.text = first.text.replace(/^\s+/, "");
    const last = runs[runs.length - 1]!;
    if (!last.code) last.text = last.text.replace(/\s+$/, "");
    return normalizeLine(runs);
}

/** Inline content of an element into `builder` (blocks inside become new lines). */
function walkInline(node: Node, builder: LineBuilder, bold: boolean, href: string | null): void {
    if (node.nodeType === Node.TEXT_NODE) {
        builder.text(node.textContent ?? "", bold, href);
        return;
    }
    if (!(node instanceof Element)) return;
    const tag = node.tagName;
    if (tag === "BR") return builder.breakLine();
    if (tag === "CODE") {
        const text = (node.textContent ?? "").replace(/\s+/g, " ");
        if (text.trim() !== "") builder.push({ text, code: true });
        return;
    }
    if (tag === "PRE") {
        builder.breakLine();
        for (const line of (node.textContent ?? "").split("\n")) {
            if (line.trim() !== "") builder.push({ text: line, code: true });
            builder.breakLine();
        }
        return;
    }
    if (LIST_TAGS.has(tag)) {
        nestedListLines(node, builder, 1);
        return;
    }
    const block = tag === "P" || HEADINGS.has(tag) || tag === "BLOCKQUOTE" || tag === "TABLE" || tag === "TR";
    if (block) builder.breakLine();
    const nextBold = bold || tag === "STRONG" || HEADINGS.has(tag) || tag === "TH";
    const nextHref = tag === "A" ? (safeHref(node.getAttribute("href") ?? "") ?? href) : href;
    for (const child of Array.from(node.childNodes)) {
        walkInline(child, builder, nextBold, nextHref);
        if (tag === "TR" && child instanceof Element && child.nextElementSibling) builder.text(" · ", false, null);
    }
    if (block) builder.breakLine();
}

/** A list inside a quote (which holds only lines): its items as "• " / "1. " lines. */
function nestedListLines(list: Element, builder: LineBuilder, depth: number): void {
    const ordered = list.tagName === "OL";
    let number = Number(list.getAttribute("start") ?? "1") || 1;
    for (const item of Array.from(list.children)) {
        if (item.tagName !== "LI") continue;
        builder.breakLine();
        const indent = "  ".repeat(depth - 1);
        builder.push({ text: `${indent}${ordered ? `${number}. ` : depth > 1 ? "◦ " : "• "}` });
        number += 1;
        for (const child of Array.from(item.childNodes)) {
            if (child instanceof Element && LIST_TAGS.has(child.tagName)) nestedListLines(child, builder, depth + 1);
            else if (child instanceof Element && child.tagName === "P") {
                for (const grand of Array.from(child.childNodes)) walkInline(grand, builder, false, null);
            } else walkInline(child, builder, false, null);
        }
    }
    builder.breakLine();
}

function linesOf(element: Element, bold = false): LightLine[] {
    const builder = new LineBuilder();
    for (const child of Array.from(element.childNodes)) walkInline(child, builder, bold, null);
    return builder.done();
}

/**
 * A pasted `<ul>` / `<ol>` as a list: each item's own text (its paragraphs on separate lines) and
 * its nested lists, merged into one, down to `LIGHT_LIST_MAX_DEPTH` levels; deeper items join the
 * deepest level after their parent.
 */
function htmlList(list: Element, depth: number): LightDocList {
    const start = Number(list.getAttribute("start") ?? "1");
    const items: LightDocItem[] = [];
    for (const item of Array.from(list.children)) {
        if (item.tagName !== "LI") continue;
        const builder = new LineBuilder();
        const nested: LightDocList[] = [];
        let first = true;
        for (const child of Array.from(item.childNodes)) {
            if (child instanceof Element && LIST_TAGS.has(child.tagName)) {
                nested.push(htmlList(child, depth + 1));
                continue;
            }
            if (child instanceof Element && child.tagName === "P") {
                if (!first) builder.breakLine();
                for (const grand of Array.from(child.childNodes)) walkInline(grand, builder, false, null);
                first = false;
                continue;
            }
            walkInline(child, builder, false, null);
            if (child instanceof Element || (child.textContent ?? "").trim() !== "") first = false;
        }
        const out: LightDocItem = { lines: builder.done() };
        const children = nested.flatMap((sub) => sub.items);
        const deepest = depth >= LIGHT_LIST_MAX_DEPTH;
        if (children.length > 0 && !deepest) out.list = { ...nested[0]!, items: children };
        if (out.lines.length > 0 || out.list) items.push(out);
        if (deepest) items.push(...children);
    }
    return { ordered: list.tagName === "OL", start: Number.isInteger(start) && start >= 0 ? start : 1, items };
}

function cellLines(cell: Element): LightLine {
    const lines = linesOf(cell);
    const out: LightLine = [];
    lines.forEach((line, index) => {
        if (index > 0) out.push({ text: " " });
        out.push(...line);
    });
    return normalizeLine(out);
}

/** A table → one bullet item per body row (`**Header:** value · …`), like a pasted Markdown table. */
function tableBlock(table: Element): LightDocBlock | null {
    const rows = Array.from(table.querySelectorAll("tr")).filter((row) => row.closest("table") === table);
    if (rows.length === 0) return null;
    const cells = (row: Element) => Array.from(row.children).filter((cell) => cell.tagName === "TD" || cell.tagName === "TH");
    const firstIsHeader = cells(rows[0]!).every((cell) => cell.tagName === "TH") || rows[0]!.parentElement?.tagName === "THEAD";
    const header = firstIsHeader ? cells(rows[0]!).map(cellLines) : [];
    const body = (firstIsHeader ? rows.slice(1) : rows).map((row) => cells(row).map(cellLines));
    const items = body
        .map((row): LightLine => {
            const line: LightLine = [];
            row.forEach((cell, index) => {
                if (cell.length === 0) return;
                if (line.length > 0) line.push({ text: " · " });
                const label = header[index] ?? [];
                if (header.length > 1 && label.length > 0) {
                    line.push(...label.map((run) => (run.code ? run : { ...run, bold: true })), { text: ": ", bold: true });
                }
                line.push(...cell);
            });
            return normalizeLine(line);
        })
        .filter((line) => line.length > 0)
        .map((line): LightDocItem => ({ lines: [line] }));
    if (items.length === 0) {
        if (header.length === 0) return null;
        const line: LightLine = [];
        header.forEach((cell, index) => {
            if (index > 0) line.push({ text: " · " });
            line.push(...cell.map((run) => (run.code ? run : { ...run, bold: true })));
        });
        return { type: "paragraph", lines: [normalizeLine(line)] };
    }
    return { type: "list", ordered: false, start: 1, items };
}

/** Block-level walk: paragraphs, headings, lists, quotes, code and tables; loose inline runs become paragraphs. */
function walkBlocks(root: Element): LightDocBlock[] {
    const blocks: LightDocBlock[] = [];
    let loose = new LineBuilder();
    const flushLoose = () => {
        const lines = loose.done();
        if (lines.length > 0) blocks.push({ type: "paragraph", lines });
        loose = new LineBuilder();
    };
    for (const node of Array.from(root.childNodes)) {
        if (!(node instanceof Element)) {
            walkInline(node, loose, false, null);
            continue;
        }
        const tag = node.tagName;
        if (tag === "P") {
            flushLoose();
            blocks.push({ type: "paragraph", lines: linesOf(node) });
        } else if (HEADINGS.has(tag)) {
            flushLoose();
            blocks.push({ type: "paragraph", lines: linesOf(node, true) });
        } else if (LIST_TAGS.has(tag)) {
            flushLoose();
            const list = htmlList(node, 1);
            if (list.items.length > 0) blocks.push({ type: "list", ...list });
        } else if (tag === "BLOCKQUOTE") {
            flushLoose();
            const builder = new LineBuilder();
            for (const child of Array.from(node.childNodes)) walkInline(child, builder, false, null);
            const lines = builder.done();
            if (lines.length > 0) blocks.push({ type: "quote", lines });
        } else if (tag === "PRE") {
            flushLoose();
            const text = (node.textContent ?? "").replace(/\s+$/, "").replace(/^\n/, "");
            if (text.trim() !== "") blocks.push({ type: "code", lang: fenceLang(node.getAttribute("data-language")), text });
        } else if (tag === "TABLE") {
            flushLoose();
            const block = tableBlock(node);
            if (block) blocks.push(block);
        } else if (tag === "HR") {
            flushLoose();
        } else if (tag === "BR") {
            loose.breakLine();
        } else {
            walkInline(node, loose, false, null);
        }
    }
    flushLoose();
    return blocks;
}
