import { autolinkText, type LightInline, parseLightMarkdown, safeHref } from "@raayti/shared/light-markdown";

/**
 * The support editor's document model, between the stored light-markdown text
 * (`@raayti/shared/light-markdown`, `docs/support.md` §5) and the editor's ProseMirror JSON. It
 * holds exactly what light markdown can carry: paragraphs and quotes made of lines, flat bullet
 * and numbered lists, code blocks, and runs of text that are bold, inline code or a link. Pure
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

export type LightDocBlock =
    | { type: "paragraph"; lines: LightLine[] }
    | { type: "quote"; lines: LightLine[] }
    | { type: "list"; ordered: boolean; start: number; items: LightLine[][] }
    | { type: "code"; lang: string | null; text: string };

/** The language a fence may name (the parser's own pattern). */
const FENCE_LANG = /^[A-Za-z0-9_+-]{1,20}$/;
/** A code line the parser would read as a fence; a zero-width space in front keeps it code. */
const FENCE_LIKE = /^\s{0,3}```/;
/** Continuation lines of a list item: deep enough that no marker at their start reads as a new item. */
const CONTINUATION = "    ";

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

function serializeBlock(block: LightDocBlock): string {
    switch (block.type) {
        case "paragraph":
            return nonEmptyLines(block.lines)
                .map((line) => line.trimStart())
                .join("\n")
                .replace(/\n{3,}/g, "\n\n");
        case "quote":
            return nonEmptyLines(block.lines)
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
        case "list": {
            const items = block.items
                .map((item) => nonEmptyLines(item).filter((line) => line.trim() !== ""))
                .filter((lines) => lines.length > 0);
            return items
                .map((lines, index) => {
                    const marker = block.ordered ? `${block.start + index}.` : "-";
                    const [first, ...rest] = lines;
                    return [`${marker} ${first!.trimStart()}`, ...rest.map((line) => `${CONTINUATION}${line.trimStart()}`)].join(
                        "\n",
                    );
                })
                .join("\n");
        }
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

/** Stored light markdown → the editor's document model. */
export function lightDocFromSource(source: string): LightDocBlock[] {
    return parseLightMarkdown(source).map((block): LightDocBlock => {
        switch (block.type) {
            case "paragraph":
                return { type: "paragraph", lines: linesOfInline(block.children) };
            case "quote":
                return { type: "quote", lines: linesOfInline(block.children) };
            case "code_block":
                return { type: "code", lang: block.lang, text: block.text };
            case "list":
                return {
                    type: "list",
                    ordered: block.ordered,
                    start: block.start,
                    items: block.items.map((item) => linesOfInline(item)),
                };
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

function paragraphJson(lines: LightLine[]): PmNode {
    const content = inlineJson(lines);
    return content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" };
}

/** The editor's block nodes for a document (an empty document is one empty paragraph). */
export function lightDocToJson(blocks: readonly LightDocBlock[]): PmNode[] {
    const out = blocks.flatMap((block): PmNode[] => {
        switch (block.type) {
            case "paragraph":
                return [paragraphJson(block.lines)];
            case "quote":
                return [{ type: "blockquote", content: [paragraphJson(block.lines)] }];
            case "code":
                return [
                    block.text === ""
                        ? { type: "codeBlock", attrs: { language: block.lang } }
                        : { type: "codeBlock", attrs: { language: block.lang }, content: [{ type: "text", text: block.text }] },
                ];
            case "list": {
                if (block.items.length === 0) return [];
                const items = block.items.map((lines) => ({ type: "listItem", content: [paragraphJson(lines)] }));
                return [
                    block.ordered
                        ? { type: "orderedList", attrs: { start: block.start }, content: items }
                        : { type: "bulletList", content: items },
                ];
            }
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

/** The editor's JSON (`editor.getJSON().content`) → the document model. */
export function lightDocFromJson(nodes: readonly PmNode[] | undefined): LightDocBlock[] {
    const out: LightDocBlock[] = [];
    for (const node of nodes ?? []) {
        switch (node.type) {
            case "paragraph":
                out.push({ type: "paragraph", lines: linesOfJson(node.content) });
                break;
            case "blockquote":
                out.push({ type: "quote", lines: linesOfChildren(node.content) });
                break;
            case "codeBlock":
                out.push({
                    type: "code",
                    lang: fenceLang(typeof node.attrs?.language === "string" ? node.attrs.language : null),
                    text: (node.content ?? []).map((child) => child.text ?? "").join(""),
                });
                break;
            case "bulletList":
            case "orderedList": {
                const start = Number(node.attrs?.start ?? 1);
                out.push({
                    type: "list",
                    ordered: node.type === "orderedList",
                    start: Number.isInteger(start) && start >= 0 ? start : 1,
                    items: (node.content ?? []).map((item) => linesOfChildren(item.content)),
                });
                break;
            }
            default:
                out.push({ type: "paragraph", lines: linesOfChildren(node.content) });
        }
    }
    return out;
}
