import {
    autolinkText,
    LIGHT_DIR_MARK,
    LIGHT_LIST_MAX_DEPTH,
    type LightDir,
    type LightInline,
    type LightList,
    parseLightMarkdown,
    safeHref,
} from "@raayti/shared/light-markdown";

/**
 * The support editor's document model, between the stored light-markdown text
 * (`@raayti/shared/light-markdown`, `docs/support.md` §5) and the editor's ProseMirror JSON. It
 * holds exactly what light markdown can carry: paragraphs and quotes made of lines, bullet and
 * numbered lists nested up to `LIGHT_LIST_MAX_DEPTH` levels, code blocks, runs of text that are
 * bold, inline code or a link, and the direction a writer chose for a block (`dir`). Pure
 * (no tiptap import), so the paste rules and both directions of the round trip are unit-tested.
 */

/** A run of text with the marks light markdown knows. A code run carries no other mark. */
export interface LightRun {
    text: string;
    bold?: boolean;
    code?: boolean;
    href?: string;
}

/** One line of a paragraph, quote or list item; lines are joined by hard breaks. */
export type LightLine = LightRun[];

export type { LightDir };

/** A list item: its lines, the direction its writer chose, and the list nested under it. */
export interface LightDocItem {
    lines: LightLine[];
    dir?: LightDir;
    list?: LightDocList;
}

export interface LightDocList {
    ordered: boolean;
    start: number;
    items: LightDocItem[];
}

export type LightDocBlock =
    | { type: "paragraph"; lines: LightLine[]; dir?: LightDir }
    | { type: "quote"; lines: LightLine[]; dir?: LightDir }
    | ({ type: "list" } & LightDocList)
    | { type: "code"; lang: string | null; text: string };

/** A chosen direction, or `undefined` for anything else (a stored attribute, a stray value). */
export function readDir(value: unknown): LightDir | undefined {
    return value === "ltr" || value === "rtl" ? value : undefined;
}

/** The language a fence may name (the parser's own pattern). */
const FENCE_LANG = /^[A-Za-z0-9_+-]{1,20}$/;
/** A code line the parser would read as a fence; a zero-width space in front keeps it code. */
const FENCE_LIKE = /^\s{0,3}```/;
/** One nesting level of a list, and the indent of an item's continuation lines past its marker. */
const LEVEL = "    ";
/** A continuation line the parser would read as a new item; a zero-width space in front keeps it text. */
const MARKER_LIKE = /^(?:[-*•]|[0-9۰-۹٠-٩]{1,3}[.)])\s/;

/** A code block's language, or `null` when the fence cannot carry it. */
export function fenceLang(raw: string | null | undefined): string | null {
    const lang = (raw ?? "").trim().split(/\s+/)[0] ?? "";
    return FENCE_LANG.test(lang) ? lang.toLowerCase() : null;
}

function sameMarks(a: LightRun, b: LightRun): boolean {
    return Boolean(a.bold) === Boolean(b.bold) && Boolean(a.code) === Boolean(b.code) && a.href === b.href;
}

/** Joins neighbouring runs with the same marks and drops empty ones. */
export function normalizeLine(line: LightLine): LightLine {
    const out: LightLine = [];
    for (const run of line) {
        if (run.text === "") continue;
        const clean: LightRun = { text: run.text };
        if (run.code) clean.code = true;
        else {
            if (run.bold) clean.bold = true;
            if (run.href) clean.href = run.href;
        }
        const last = out[out.length - 1];
        if (last && sameMarks(last, clean)) last.text += clean.text;
        else out.push(clean);
    }
    return out;
}

/** The text a link run is written as: the URL itself, or `text (url)` when the words differ. */
function linkSource(run: LightRun): string {
    const href = run.href!;
    const text = run.text.trim();
    if (text === "") return href;
    if (safeHref(text) !== null) return text;
    return `${run.text} (${href})`;
}

/** One run as light markdown, without its bold. */
function runSource(run: LightRun): string {
    if (run.code) {
        if (run.text.includes("`") || run.text.trim() === "") return run.text;
        return `\`${run.text}\``;
    }
    if (run.href) return linkSource(run);
    return run.text;
}

/**
 * One line as light markdown. Bold wraps a group of neighbouring bold runs (a link inside bold
 * stays inside), never a code span (the parser reads code first, so `**a `b`**` would break), and
 * keeps its edge whitespace outside the stars (the parser refuses `** a**`).
 */
export function serializeLine(line: LightLine): string {
    const runs = normalizeLine(line);
    let out = "";
    let index = 0;
    while (index < runs.length) {
        const run = runs[index]!;
        if (!run.bold) {
            out += runSource(run);
            index += 1;
            continue;
        }
        let inner = "";
        while (index < runs.length && runs[index]!.bold) {
            inner += runSource(runs[index]!);
            index += 1;
        }
        const lead = /^\s*/.exec(inner)![0];
        const trail = /\s*$/.exec(inner)![0];
        const core = inner.trim();
        out += core === "" || core.includes("**") ? inner : `${lead}**${core}**${trail}`;
    }
    return out;
}

function nonEmptyLines(lines: LightLine[]): string[] {
    const out = lines.map((line) => serializeLine(line).replace(/\s+$/, ""));
    while (out.length > 0 && out[0]!.trim() === "") out.shift();
    while (out.length > 0 && out[out.length - 1]!.trim() === "") out.pop();
    return out;
}

/** The first line with the writer's direction mark in front of it. */
function withDir(lines: string[], dir: LightDir | undefined): string[] {
    if (!dir || lines.length === 0) return lines;
    return [`${LIGHT_DIR_MARK[dir]}${lines[0]!.trimStart()}`, ...lines.slice(1)];
}

/** A list's items, nested lists indented one {@link LEVEL} per depth (flattened past the deepest). */
function serializeList(list: LightDocList, depth: number): string[] {
    const indent = LEVEL.repeat(Math.min(depth, LIGHT_LIST_MAX_DEPTH - 1));
    const out: string[] = [];
    let number = list.start;
    for (const item of list.items) {
        const lines = withDir(
            nonEmptyLines(item.lines)
                .filter((line) => line.trim() !== "")
                .map((line) => line.trimStart()),
            item.dir,
        );
        const nested = item.list ? serializeList(item.list, depth + 1) : [];
        if (lines.length === 0 && nested.length === 0) continue;
        const marker = list.ordered ? `${number}.` : "-";
        number += 1;
        const [first = "", ...rest] = lines;
        out.push(`${indent}${marker} ${first}`);
        for (const line of rest) out.push(`${indent}${LEVEL}${MARKER_LIKE.test(line) ? "\u200b" : ""}${line}`);
        out.push(...nested);
    }
    return out;
}

function serializeBlock(block: LightDocBlock): string {
    switch (block.type) {
        case "paragraph":
            return withDir(
                nonEmptyLines(block.lines).map((line) => line.trimStart()),
                block.dir,
            )
                .join("\n")
                .replace(/\n{3,}/g, "\n\n");
        case "quote":
            return withDir(nonEmptyLines(block.lines), block.dir)
                .map((line) => (line.trim() === "" ? ">" : `> ${line.trimStart()}`))
                .join("\n");
        case "code": {
            const text = block.text
                .replace(/\s+$/, "")
                .split("\n")
                .map((line) => (FENCE_LIKE.test(line) ? `\u200b${line}` : line))
                .join("\n");
            if (text.trim() === "") return "";
            return `\`\`\`${block.lang ?? ""}\n${text}\n\`\`\``;
        }
        case "list":
            return serializeList(block, 0).join("\n");
    }
}

/** The document as stored light markdown; blocks are separated by a blank line. */
export function serializeLightDoc(blocks: readonly LightDocBlock[]): string {
    return blocks
        .map(serializeBlock)
        .filter((source) => source.trim() !== "")
        .join("\n\n");
}

/** Light-markdown inline nodes → lines of runs. */
export function linesOfInline(nodes: LightInline[], bold = false): LightLine[] {
    const lines: LightLine[] = [[]];
    const push = (run: LightRun) => lines[lines.length - 1]!.push(run);
    const walk = (list: LightInline[], strong: boolean) => {
        for (const node of list) {
            switch (node.type) {
                case "text":
                    push(strong ? { text: node.text, bold: true } : { text: node.text });
                    break;
                case "code":
                    push({ text: node.text, code: true });
                    break;
                case "link":
                    push(strong ? { text: node.text, href: node.href, bold: true } : { text: node.text, href: node.href });
                    break;
                case "strong":
                    walk(node.children, true);
                    break;
                case "break":
                    lines.push([]);
                    break;
            }
        }
    };
    walk(nodes, bold);
    return lines.map(normalizeLine);
}

/** Plain text → runs, with bare `http(s)` URLs as links (nothing else is read as markup). */
export function linkifyRuns(text: string, bold = false): LightRun[] {
    return linesOfInline(autolinkText(text), bold)[0] ?? [];
}

function docList(list: LightList): LightDocList {
    return {
        ordered: list.ordered,
        start: list.start,
        items: list.items.map((item) => {
            const out: LightDocItem = { lines: linesOfInline(item.children) };
            if (item.dir) out.dir = item.dir;
            if (item.list) out.list = docList(item.list);
            return out;
        }),
    };
}

/** Stored light markdown → the editor's document model. */
export function lightDocFromSource(source: string): LightDocBlock[] {
    return parseLightMarkdown(source).map((block): LightDocBlock => {
        switch (block.type) {
            case "paragraph":
            case "quote": {
                const lines = linesOfInline(block.children);
                return block.dir ? { type: block.type, lines, dir: block.dir } : { type: block.type, lines };
            }
            case "code_block":
                return { type: "code", lang: block.lang, text: block.text };
            case "list":
                return { type: "list", ...docList(block) };
        }
    });
}

/** The ProseMirror JSON shape the support editor reads and writes (a subset of tiptap's `JSONContent`). */
export interface PmNode {
    type: string;
    attrs?: Record<string, unknown>;
    content?: PmNode[];
    marks?: { type: string; attrs?: Record<string, unknown> }[];
    text?: string;
}

function inlineJson(lines: LightLine[]): PmNode[] {
    const out: PmNode[] = [];
    lines.forEach((line, index) => {
        if (index > 0) out.push({ type: "hardBreak" });
        for (const run of normalizeLine(line)) {
            const marks: NonNullable<PmNode["marks"]> = [];
            if (run.code) marks.push({ type: "code" });
            else {
                if (run.bold) marks.push({ type: "bold" });
                if (run.href) marks.push({ type: "link", attrs: { href: run.href } });
            }
            out.push(marks.length > 0 ? { type: "text", text: run.text, marks } : { type: "text", text: run.text });
        }
    });
    return out;
}

function paragraphJson(lines: LightLine[], dir?: LightDir): PmNode {
    const content = inlineJson(lines);
    const node: PmNode = { type: "paragraph" };
    if (dir) node.attrs = { dir };
    if (content.length > 0) node.content = content;
    return node;
}

function listJson(list: LightDocList): PmNode {
    const items = list.items.map((item) => {
        const content = [paragraphJson(item.lines, item.dir)];
        if (item.list && item.list.items.length > 0) content.push(listJson(item.list));
        return { type: "listItem", content };
    });
    return list.ordered
        ? { type: "orderedList", attrs: { start: list.start }, content: items }
        : { type: "bulletList", content: items };
}

/** The editor's block nodes for a document (an empty document is one empty paragraph). */
export function lightDocToJson(blocks: readonly LightDocBlock[]): PmNode[] {
    const out = blocks.flatMap((block): PmNode[] => {
        switch (block.type) {
            case "paragraph":
                return [paragraphJson(block.lines, block.dir)];
            case "quote":
                return [{ type: "blockquote", content: [paragraphJson(block.lines, block.dir)] }];
            case "code":
                return [
                    block.text === ""
                        ? { type: "codeBlock", attrs: { language: block.lang } }
                        : { type: "codeBlock", attrs: { language: block.lang }, content: [{ type: "text", text: block.text }] },
                ];
            case "list":
                return block.items.length === 0 ? [] : [listJson(block)];
        }
    });
    return out.length > 0 ? out : [{ type: "paragraph" }];
}

/** Lines of a textblock's inline JSON (hard breaks split lines). */
function linesOfJson(nodes: readonly PmNode[] | undefined): LightLine[] {
    const lines: LightLine[] = [[]];
    for (const node of nodes ?? []) {
        if (node.type === "hardBreak") {
            lines.push([]);
            continue;
        }
        if (node.type !== "text" || !node.text) continue;
        const marks = new Set((node.marks ?? []).map((mark) => mark.type));
        const link = (node.marks ?? []).find((mark) => mark.type === "link");
        const href = typeof link?.attrs?.href === "string" ? safeHref(link.attrs.href) : null;
        const run: LightRun = { text: node.text };
        if (marks.has("code")) run.code = true;
        if (marks.has("bold")) run.bold = true;
        if (href) run.href = href;
        lines[lines.length - 1]!.push(run);
    }
    return lines.map(normalizeLine);
}

/** Every line of a block's textblocks, an empty line between two of them. */
function linesOfChildren(nodes: readonly PmNode[] | undefined): LightLine[] {
    const out: LightLine[] = [];
    for (const node of nodes ?? []) {
        if (out.length > 0) out.push([]);
        out.push(
            ...(node.content?.some((child) => child.type === "text" || child.type === "hardBreak")
                ? linesOfJson(node.content)
                : linesOfChildren(node.content)),
        );
    }
    return out;
}

const LIST_TYPES = new Set(["bulletList", "orderedList"]);

function docListFromJson(node: PmNode): LightDocList {
    const start = Number(node.attrs?.start ?? 1);
    return {
        ordered: node.type === "orderedList",
        start: Number.isInteger(start) && start >= 0 ? start : 1,
        items: (node.content ?? []).map((item) => {
            const children = item.content ?? [];
            const text = children.filter((child) => !LIST_TYPES.has(child.type));
            const nested = children.filter((child) => LIST_TYPES.has(child.type));
            const out: LightDocItem = { lines: linesOfChildren(text) };
            const dir = readDir(text[0]?.attrs?.dir);
            if (dir) out.dir = dir;
            if (nested.length > 0) {
                const lists = nested.map(docListFromJson);
                out.list = { ...lists[0]!, items: lists.flatMap((list) => list.items) };
            }
            return out;
        }),
    };
}

/** The editor's JSON (`editor.getJSON().content`) → the document model. */
export function lightDocFromJson(nodes: readonly PmNode[] | undefined): LightDocBlock[] {
    const out: LightDocBlock[] = [];
    for (const node of nodes ?? []) {
        switch (node.type) {
            case "paragraph":
            case "blockquote": {
                const dir = readDir((node.type === "paragraph" ? node : node.content?.[0])?.attrs?.dir);
                const lines = node.type === "paragraph" ? linesOfJson(node.content) : linesOfChildren(node.content);
                const type = node.type === "paragraph" ? "paragraph" : "quote";
                out.push(dir ? { type, lines, dir } : { type, lines });
                break;
            }
            case "codeBlock":
                out.push({
                    type: "code",
                    lang: fenceLang(typeof node.attrs?.language === "string" ? node.attrs.language : null),
                    text: (node.content ?? []).map((child) => child.text ?? "").join(""),
                });
                break;
            case "bulletList":
            case "orderedList":
                out.push({ type: "list", ...docListFromJson(node) });
                break;
            default:
                out.push({ type: "paragraph", lines: linesOfChildren(node.content) });
        }
    }
    return out;
}
