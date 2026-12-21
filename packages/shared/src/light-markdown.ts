/**
 * Light markdown for support messages (`docs/support.md` §5 "Body format"): the plain text a member
 * or operator types, with a small, predictable subset read out of it.
 *
 * - `**bold**`
 * - bullet lists (`- `, `* `, `• `) and numbered lists (`1. `, `1) `, Persian digits too)
 * - inline code (`` `x` ``) and fenced code blocks (```` ``` ````)
 * - quotes: consecutive lines that start with `> ` (one level; a nested `>>` reads as one)
 * - autolinks: bare `http://` / `https://` URLs (nothing else becomes a link)
 *
 * The parser returns a tree, never HTML: each panel renders the nodes with its own elements and
 * classes, so text is always text and there is exactly one place that decides what is a link. No
 * raw HTML is recognised; `<b>` stays the four characters it is. Only `http:` / `https:` hrefs are
 * ever produced, re-serialised through `URL`, so a `javascript:` or `data:` URL can never come out.
 *
 * Pure and dependency-free; the API uses {@link lightMarkdownToText} for `body_text` and search.
 */

/** An inline run inside a paragraph or a list item. */
export type LightInline =
    | { type: "text"; text: string }
    | { type: "strong"; children: LightInline[] }
    | { type: "code"; text: string }
    | { type: "link"; href: string; text: string }
    | { type: "break" };

/** A block of a parsed message. */
export type LightBlock =
    | { type: "paragraph"; children: LightInline[] }
    | { type: "list"; ordered: boolean; start: number; items: LightInline[][] }
    | { type: "code_block"; lang: string | null; text: string }
    | { type: "quote"; children: LightInline[] };

/** The longest source the parser reads; anything beyond it is cut (the API caps bodies well below it). */
export const LIGHT_MARKDOWN_MAX_SOURCE = 50_000;

const FENCE = /^\s{0,3}```\s*([A-Za-z0-9_+-]{0,20})\s*$/;
const BULLET = /^\s{0,3}[-*•]\s+(.*)$/;
const ORDERED = /^\s{0,3}([0-9۰-۹٠-٩]{1,3})[.)]\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const URL_START = /https?:\/\//gi;
const TRAILING_PUNCTUATION = /[.,;:!?'"»«،؛…]+$/;

/** Persian / Arabic-Indic digits → ASCII, for list numbers. */
function asciiDigits(value: string): string {
    return value
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** Normalises newlines and strips control characters other than tab and newline. */
function clean(source: string): string {
    return (
        source
            .slice(0, LIGHT_MARKDOWN_MAX_SOURCE)
            .replace(/\r\n?/g, "\n")
            // oxlint-disable-next-line no-control-regex -- removing stray control characters from message source is the point
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    );
}

/**
 * The safe href for a candidate URL, or `null`. Only `http:` / `https:` with a host survive; the
 * result is the `URL` serialisation, so quoting and encoding are canonical.
 */
export function safeHref(candidate: string): string | null {
    let url: URL;
    try {
        url = new URL(candidate);
    } catch {
        return null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    return url.toString();
}

/** Trims the punctuation a sentence puts after a URL, keeping a `)` the URL itself opened. */
function trimUrl(raw: string): string {
    let url = raw.replace(TRAILING_PUNCTUATION, "");
    while (url.endsWith(")")) {
        const opens = url.split("(").length - 1;
        const closes = url.split(")").length - 1;
        if (closes <= opens) break;
        url = url.slice(0, -1).replace(TRAILING_PUNCTUATION, "");
    }
    return url;
}

/**
 * Splits plain text into text and link nodes: bare `http(s)` URLs only, trailing sentence
 * punctuation left out. Exported for the dashboard's paste, which links URLs the same way.
 */
export function autolinkText(text: string): LightInline[] {
    return autolink(text);
}

function autolink(text: string): LightInline[] {
    const out: LightInline[] = [];
    let cursor = 0;
    URL_START.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = URL_START.exec(text)) !== null) {
        const start = match.index;
        const prev = start > 0 ? text[start - 1]! : "";
        if (/[A-Za-z0-9]/.test(prev)) continue;
        const rest = text.slice(start);
        const raw = /^\S+/.exec(rest)?.[0] ?? "";
        const url = trimUrl(raw);
        const href = url.length > match[0].length ? safeHref(url) : null;
        if (!href) {
            URL_START.lastIndex = start + Math.max(raw.length, 1);
            continue;
        }
        if (start > cursor) out.push({ type: "text", text: text.slice(cursor, start) });
        out.push({ type: "link", href, text: url });
        cursor = start + url.length;
        URL_START.lastIndex = cursor;
    }
    if (cursor < text.length) out.push({ type: "text", text: text.slice(cursor) });
    return out;
}

/** Parses bold and links in a run that holds no code span. */
function parseEmphasis(text: string, allowStrong: boolean): LightInline[] {
    if (!allowStrong) return autolink(text);
    const out: LightInline[] = [];
    let cursor = 0;
    while (cursor < text.length) {
        const open = text.indexOf("**", cursor);
        if (open === -1) break;
        const close = text.indexOf("**", open + 2);
        if (close === -1) break;
        const inner = text.slice(open + 2, close);
        if (inner.trim().length === 0 || /^\s|\s$/.test(inner)) {
            out.push(...autolink(text.slice(cursor, open + 2)));
            cursor = open + 2;
            continue;
        }
        if (open > cursor) out.push(...autolink(text.slice(cursor, open)));
        out.push({ type: "strong", children: autolink(inner) });
        cursor = close + 2;
    }
    if (cursor < text.length) out.push(...autolink(text.slice(cursor)));
    return out;
}

/** Merges adjacent text nodes (the passes above can split them). */
function mergeText(nodes: LightInline[]): LightInline[] {
    const out: LightInline[] = [];
    for (const node of nodes) {
        const last = out[out.length - 1];
        if (node.type === "text" && last?.type === "text") {
            last.text += node.text;
        } else if (node.type === "strong") {
            out.push({ type: "strong", children: mergeText(node.children) });
        } else {
            out.push(node.type === "text" ? { ...node } : node);
        }
    }
    return out.filter((node) => node.type !== "text" || node.text.length > 0);
}

/** Parses one line of inline content: code spans first (their content is literal), then bold and links. */
export function parseInline(line: string): LightInline[] {
    const out: LightInline[] = [];
    let cursor = 0;
    while (cursor < line.length) {
        const open = line.indexOf("`", cursor);
        if (open === -1) break;
        const close = line.indexOf("`", open + 1);
        if (close === -1) break;
        if (close === open + 1) {
            out.push(...parseEmphasis(line.slice(cursor, close + 1), true));
            cursor = close + 1;
            continue;
        }
        if (open > cursor) out.push(...parseEmphasis(line.slice(cursor, open), true));
        out.push({ type: "code", text: line.slice(open + 1, close) });
        cursor = close + 1;
    }
    if (cursor < line.length) out.push(...parseEmphasis(line.slice(cursor), true));
    return mergeText(out);
}

/** Inline content of several lines joined by hard breaks. */
function inlineLines(lines: string[]): LightInline[] {
    const out: LightInline[] = [];
    lines.forEach((line, index) => {
        if (index > 0) out.push({ type: "break" });
        out.push(...parseInline(line.trim()));
    });
    return out;
}

/** Parses a message body into blocks. Blank input gives `[]`. */
export function parseLightMarkdown(source: string): LightBlock[] {
    const lines = clean(source).split("\n");
    const blocks: LightBlock[] = [];
    let paragraph: string[] = [];
    let list: { ordered: boolean; start: number; items: string[][] } | null = null;

    const flushParagraph = () => {
        if (paragraph.length > 0) blocks.push({ type: "paragraph", children: inlineLines(paragraph) });
        paragraph = [];
    };
    const flushList = () => {
        if (list) {
            blocks.push({ type: "list", ordered: list.ordered, start: list.start, items: list.items.map(inlineLines) });
        }
        list = null;
    };

    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i]!;
        const fence = FENCE.exec(line);
        if (fence) {
            const body: string[] = [];
            let j = i + 1;
            while (j < lines.length && !FENCE.test(lines[j]!)) {
                body.push(lines[j]!);
                j += 1;
            }
            if (j < lines.length) {
                flushParagraph();
                flushList();
                blocks.push({ type: "code_block", lang: fence[1] ? fence[1] : null, text: body.join("\n") });
                i = j;
                continue;
            }
        }
        if (line.trim() === "") {
            flushParagraph();
            flushList();
            continue;
        }
        const quote = QUOTE.exec(line);
        if (quote) {
            flushParagraph();
            flushList();
            const body: string[] = [];
            let j = i;
            let match: RegExpExecArray | null;
            while (j < lines.length && (match = QUOTE.exec(lines[j]!)) !== null) {
                body.push(match[1]!.replace(/^(?:\s*>)+\s?/, ""));
                j += 1;
            }
            const kept = body.filter((entry, index) => entry.trim() !== "" || (index > 0 && index < body.length - 1));
            if (kept.some((entry) => entry.trim() !== "")) blocks.push({ type: "quote", children: inlineLines(kept) });
            i = j - 1;
            continue;
        }
        const bullet = BULLET.exec(line);
        const ordered = bullet ? null : ORDERED.exec(line);
        if (bullet || ordered) {
            flushParagraph();
            const isOrdered = Boolean(ordered);
            const content = bullet ? bullet[1]! : ordered![2]!;
            const current = list as { ordered: boolean; start: number; items: string[][] } | null;
            if (!current || current.ordered !== isOrdered) {
                flushList();
                list = { ordered: isOrdered, start: ordered ? Number(asciiDigits(ordered[1]!)) : 1, items: [] };
            }
            list!.items.push([content]);
            continue;
        }
        const current = list as { ordered: boolean; start: number; items: string[][] } | null;
        if (current && /^\s{2,}\S/.test(line)) {
            current.items[current.items.length - 1]!.push(line);
            continue;
        }
        flushList();
        paragraph.push(line);
    }
    flushParagraph();
    flushList();
    return blocks;
}

/** Plain text of inline nodes. */
function inlineText(nodes: LightInline[]): string {
    return nodes
        .map((node) => {
            switch (node.type) {
                case "text":
                case "code":
                case "link":
                    return node.text;
                case "strong":
                    return inlineText(node.children);
                case "break":
                    return "\n";
            }
        })
        .join("");
}

/**
 * The message as plain text: markers removed, list items one per line, blocks separated by a blank
 * line. Used for `body_text`, search, notification previews and SMS.
 */
export function lightMarkdownToText(source: string): string {
    return parseLightMarkdown(source)
        .map((block) => {
            switch (block.type) {
                case "paragraph":
                case "quote":
                    return inlineText(block.children);
                case "code_block":
                    return block.text;
                case "list":
                    return block.items
                        .map((item, index) => `${block.ordered ? `${block.start + index}.` : "-"} ${inlineText(item)}`)
                        .join("\n");
            }
        })
        .join("\n\n");
}

/** Every link href in a message, in order, for previews and link checks. */
export function lightMarkdownLinks(source: string): string[] {
    const hrefs: string[] = [];
    const walk = (nodes: LightInline[]) => {
        for (const node of nodes) {
            if (node.type === "link") hrefs.push(node.href);
            else if (node.type === "strong") walk(node.children);
        }
    };
    for (const block of parseLightMarkdown(source)) {
        if (block.type === "paragraph" || block.type === "quote") walk(block.children);
        else if (block.type === "list") block.items.forEach(walk);
    }
    return hrefs;
}
