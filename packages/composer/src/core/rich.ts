import { coerceLink, type LinkValue, linkKey, stableHref } from "@calibra/links";

import { checkPlainText, checkRichRun } from "./text";
import type { Issue, LocalizedText, TextLocale } from "./types";

/**
 * Structured rich text (the `rich_text` field kind): a short list of blocks — headings, paragraphs,
 * quotes, lists and section dividers — whose text is plain strings with two marks (bold, italic) and structured links.
 * **No markup is ever stored**: the editor converts its ProseMirror JSON with
 * {@link richFromProseMirror}, the validator checks every string, and the storefront renders runs
 * as React text nodes. Heading anchors are derived when rendering (`h-{index}`), never stored.
 */

export type RichMark = "b" | "i";

/** A stretch of a paragraph with the same marks and link. Its edge spaces are part of the text. */
export interface RichRun {
    text: string;
    marks?: RichMark[];
    link?: LinkValue;
}

export type RichBlock =
    | { t: "h2" | "h3"; text: string }
    | { t: "p" | "quote"; runs: RichRun[] }
    | { t: "ul" | "ol"; items: RichRun[][] }
    /** A section divider (a horizontal rule). Added after v1 documents; an old document never holds one. */
    | { t: "hr" };

/** One locale's rich document. */
export interface RichDoc {
    v: 1;
    blocks: RichBlock[];
}

/** The stored value of a `rich_text` field: one document per locale. */
export type LocalizedRich = Partial<Record<TextLocale, RichDoc>>;

/** One question of a `faq_items` field. */
export interface FaqItem {
    id: string;
    /** Single line, at most 200 characters. */
    q: LocalizedText;
    /** Multi-line, at most 2000 characters and 20 line breaks. */
    a: LocalizedText;
}

/** Caps a `rich_text` field enforces (per locale). */
export interface RichLimits {
    maxBlocks: number;
    maxChars: number;
}

/** The longest heading, and the most items one list may hold. */
export const RICH_HEADING_MAX = 200;
export const RICH_LIST_MAX_ITEMS = 100;

const MARKS: readonly RichMark[] = ["b", "i"];

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sameFormat(a: RichRun, b: RichRun): boolean {
    const marksA = (a.marks ?? []).join(",");
    const marksB = (b.marks ?? []).join(",");
    if (marksA !== marksB) return false;
    if (!a.link || !b.link) return !a.link && !b.link;
    return linkKey(a.link) === linkKey(b.link) && JSON.stringify(a.link.label ?? null) === JSON.stringify(b.link.label ?? null);
}

/** Drops empty runs, merges neighbours with the same marks and link, trims the block's two edges. */
export function tidyRuns(runs: RichRun[]): RichRun[] {
    const merged: RichRun[] = [];
    for (const run of runs) {
        if (run.text === "") continue;
        const last = merged[merged.length - 1];
        if (last && sameFormat(last, run)) merged[merged.length - 1] = { ...last, text: last.text + run.text };
        else merged.push({ ...run });
    }
    if (merged.length > 0) merged[0] = { ...merged[0]!, text: merged[0]!.text.replace(/^\s+/, "") };
    const lastIndex = merged.length - 1;
    if (lastIndex >= 0) merged[lastIndex] = { ...merged[lastIndex]!, text: merged[lastIndex]!.text.replace(/\s+$/, "") };
    return merged.filter((run) => run.text !== "");
}

/** What checking one locale's document needs from the field kind. */
export interface RichCheckContext {
    limits: RichLimits;
    errors: Issue[];
    /** Reads one link (records its tenant reference); `null` with an error when it is unusable. */
    link(raw: unknown, path: (string | number)[]): LinkValue | null;
}

function checkRuns(raw: unknown, path: (string | number)[], context: RichCheckContext, count: { chars: number }): RichRun[] {
    if (!Array.isArray(raw)) {
        context.errors.push({ code: "rich_text_invalid", path });
        return [];
    }
    const runs: RichRun[] = [];
    raw.forEach((item, index) => {
        const at = [...path, index];
        if (!isRecord(item) || typeof item.text !== "string") {
            context.errors.push({ code: "rich_text_invalid", path: at });
            return;
        }
        const text = checkRichRun(item.text);
        if (!text.ok) {
            context.errors.push({ code: text.code, path: [...at, "text"] });
            return;
        }
        const run: RichRun = { text: text.value };
        if (item.marks !== undefined && item.marks !== null) {
            if (!Array.isArray(item.marks) || item.marks.some((mark) => !MARKS.includes(mark as RichMark))) {
                context.errors.push({ code: "rich_text_invalid", path: [...at, "marks"] });
                return;
            }
            const marks = MARKS.filter((mark) => (item.marks as unknown[]).includes(mark));
            if (marks.length > 0) run.marks = marks;
        }
        if (item.link !== undefined && item.link !== null) {
            const link = context.link(item.link, [...at, "link"]);
            if (link === null) return;
            run.link = link;
        }
        runs.push(run);
    });
    const tidy = tidyRuns(runs);
    for (const run of tidy) count.chars += [...run.text].length;
    return tidy;
}

/**
 * Checks one locale's rich document and returns its canonical form (`null` when it holds nothing).
 * Structure problems are `rich_text_invalid`; too many blocks or characters `rich_text_too_long`;
 * text problems carry the plain-text codes on the exact run.
 */
export function checkRichDoc(raw: unknown, path: (string | number)[], context: RichCheckContext): RichDoc | null {
    if (raw === null || raw === undefined) return null;
    if (!isRecord(raw) || (raw.v !== undefined && raw.v !== 1) || !Array.isArray(raw.blocks)) {
        context.errors.push({ code: "rich_text_invalid", path });
        return null;
    }
    const { limits, errors } = context;
    if (raw.blocks.length > limits.maxBlocks) {
        errors.push({ code: "rich_text_too_long", path: [...path, "blocks"], params: { max_blocks: limits.maxBlocks } });
        return null;
    }
    const count = { chars: 0 };
    const blocks: RichBlock[] = [];
    raw.blocks.forEach((block, index) => {
        const at = [...path, "blocks", index];
        if (!isRecord(block)) {
            errors.push({ code: "rich_text_invalid", path: at });
            return;
        }
        switch (block.t) {
            case "h2":
            case "h3": {
                if (typeof block.text !== "string") {
                    errors.push({ code: "rich_text_invalid", path: at });
                    return;
                }
                const text = checkPlainText(block.text, { maxLength: RICH_HEADING_MAX });
                if (!text.ok) {
                    errors.push({ code: text.code, path: [...at, "text"], params: text.params });
                    return;
                }
                if (text.value === "") return;
                count.chars += [...text.value].length;
                blocks.push({ t: block.t, text: text.value });
                return;
            }
            case "p":
            case "quote": {
                const runs = checkRuns(block.runs, [...at, "runs"], context, count);
                if (runs.length > 0) blocks.push({ t: block.t, runs });
                return;
            }
            case "ul":
            case "ol": {
                if (!Array.isArray(block.items)) {
                    errors.push({ code: "rich_text_invalid", path: at });
                    return;
                }
                if (block.items.length > RICH_LIST_MAX_ITEMS) {
                    errors.push({
                        code: "rich_text_too_long",
                        path: [...at, "items"],
                        params: { max_items: RICH_LIST_MAX_ITEMS },
                    });
                    return;
                }
                const items = block.items
                    .map((item, itemIndex) => checkRuns(item, [...at, "items", itemIndex], context, count))
                    .filter((runs) => runs.length > 0);
                if (items.length > 0) blocks.push({ t: block.t, items });
                return;
            }
            case "hr": {
                /** Two dividers in a row show as one. */
                if (blocks[blocks.length - 1]?.t !== "hr") blocks.push({ t: "hr" });
                return;
            }
            default:
                errors.push({ code: "rich_text_invalid", path: [...at, "t"] });
        }
    });
    if (count.chars > limits.maxChars) {
        errors.push({ code: "rich_text_too_long", path, params: { max: limits.maxChars } });
        return null;
    }
    /** Dividers alone are not content: such a document is empty. */
    return blocks.some((block) => block.t !== "hr") ? { v: 1, blocks } : null;
}

function runsText(runs: readonly RichRun[]): string {
    return runs.map((run) => run.text).join("");
}

/** The document as plain text (one line per heading, paragraph and list item): excerpts and search. */
export function richPlainText(doc: RichDoc | null | undefined): string {
    if (!doc || !Array.isArray(doc.blocks)) return "";
    const lines: string[] = [];
    for (const block of doc.blocks) {
        if ("text" in block) lines.push(block.text);
        else if ("runs" in block) lines.push(runsText(block.runs));
        else if ("items" in block) for (const item of block.items) lines.push(runsText(item));
    }
    return lines.filter((line) => line.trim() !== "").join("\n");
}

/** Every link a document carries (for reference checks and hints). */
export function richLinks(doc: RichDoc | null | undefined): LinkValue[] {
    if (!doc || !Array.isArray(doc.blocks)) return [];
    const out: LinkValue[] = [];
    const scan = (runs: readonly RichRun[]) => {
        for (const run of runs) if (run.link) out.push(run.link);
    };
    for (const block of doc.blocks) {
        if ("runs" in block) scan(block.runs);
        else if ("items" in block) for (const item of block.items) scan(item);
    }
    return out;
}

/* -------------------------------------------------------------------------------------------------
 * ProseMirror JSON (the editor's tiptap document) ⇄ RichDoc. Pure JSON, no tiptap import.
 * -----------------------------------------------------------------------------------------------*/

/** A ProseMirror JSON node (the subset the converters read and write). */
export interface ProseMirrorNode {
    type: string;
    attrs?: Record<string, unknown>;
    content?: ProseMirrorNode[];
    marks?: { type: string; attrs?: Record<string, unknown> }[];
    text?: string;
}

function runToNode(run: RichRun): ProseMirrorNode {
    const marks: NonNullable<ProseMirrorNode["marks"]> = [];
    if (run.marks?.includes("b")) marks.push({ type: "bold" });
    if (run.marks?.includes("i")) marks.push({ type: "italic" });
    if (run.link) marks.push({ type: "link", attrs: { href: stableHref(run.link) ?? "", link: run.link } });
    return marks.length > 0 ? { type: "text", text: run.text, marks } : { type: "text", text: run.text };
}

function paragraph(runs: readonly RichRun[]): ProseMirrorNode {
    return runs.length > 0 ? { type: "paragraph", content: runs.map(runToNode) } : { type: "paragraph" };
}

/** A RichDoc as ProseMirror JSON (StarterKit node names: heading, paragraph, blockquote, bulletList…). */
export function richToProseMirror(doc: RichDoc | null | undefined): ProseMirrorNode {
    const content: ProseMirrorNode[] = [];
    for (const block of doc?.blocks ?? []) {
        if ("text" in block) {
            const level = block.t === "h2" ? 2 : 3;
            content.push(
                block.text
                    ? { type: "heading", attrs: { level }, content: [{ type: "text", text: block.text }] }
                    : { type: "heading", attrs: { level } },
            );
        } else if ("runs" in block) {
            content.push(block.t === "quote" ? { type: "blockquote", content: [paragraph(block.runs)] } : paragraph(block.runs));
        } else if (block.t === "hr") {
            content.push({ type: "horizontalRule" });
        } else {
            content.push({
                type: block.t === "ul" ? "bulletList" : "orderedList",
                content: block.items.map((item) => ({ type: "listItem", content: [paragraph(item)] })),
            });
        }
    }
    return { type: "doc", content: content.length > 0 ? content : [{ type: "paragraph" }] };
}

function linkOfMark(attrs: Record<string, unknown> | undefined): LinkValue | null {
    if (!attrs) return null;
    const structured = coerceLink(attrs.link);
    if (structured.ok && structured.link) return structured.link;
    const fromHref = typeof attrs.href === "string" ? coerceLink(attrs.href) : null;
    return fromHref && fromHref.ok ? fromHref.link : null;
}

/** The text runs inside a node (nested nodes flattened, hard breaks become a space). */
function inlineRuns(node: ProseMirrorNode): RichRun[] {
    const out: RichRun[] = [];
    const walk = (current: ProseMirrorNode) => {
        if (current.type === "text" && typeof current.text === "string") {
            const run: RichRun = { text: current.text };
            const marks: RichMark[] = [];
            for (const mark of current.marks ?? []) {
                if (mark.type === "bold" || mark.type === "strong") marks.push("b");
                else if (mark.type === "italic" || mark.type === "em") marks.push("i");
                else if (mark.type === "link") {
                    const link = linkOfMark(mark.attrs);
                    if (link) run.link = link;
                }
            }
            const ordered = MARKS.filter((mark) => marks.includes(mark));
            if (ordered.length > 0) run.marks = ordered;
            out.push(run);
            return;
        }
        if (current.type === "hardBreak") {
            out.push({ text: " " });
            return;
        }
        for (const child of current.content ?? []) walk(child);
    };
    for (const child of node.content ?? []) walk(child);
    return tidyRuns(out);
}

/** The paragraphs of a container node (a blockquote, a list item), each as runs. */
function paragraphsOf(node: ProseMirrorNode): RichRun[][] {
    const out: RichRun[][] = [];
    for (const child of node.content ?? []) {
        if (
            child.type === "bulletList" ||
            child.type === "orderedList" ||
            child.type === "listItem" ||
            child.type === "blockquote"
        ) {
            out.push(...paragraphsOf(child));
        } else {
            const runs = inlineRuns(child);
            if (runs.length > 0) out.push(runs);
        }
    }
    return out;
}

/**
 * ProseMirror JSON from the editor → a RichDoc. Lenient: h1 becomes h2 and h4–h6 become h3, unknown
 * block nodes keep their text as paragraphs, nested lists flatten into the outer list, hard breaks
 * become spaces. The result still goes through the validator.
 */
export function richFromProseMirror(json: unknown): RichDoc {
    const blocks: RichBlock[] = [];
    const root = isRecord(json) ? (json as unknown as ProseMirrorNode) : { type: "doc" };
    for (const node of Array.isArray(root.content) ? root.content : []) {
        if (!isRecord(node)) continue;
        if (node.type === "heading") {
            const level = Number(node.attrs?.level ?? 2);
            const text = inlineRuns(node)
                .map((run) => run.text)
                .join("")
                .trim();
            if (text) blocks.push({ t: level <= 2 ? "h2" : "h3", text });
        } else if (node.type === "blockquote") {
            for (const runs of paragraphsOf(node)) blocks.push({ t: "quote", runs });
        } else if (node.type === "bulletList" || node.type === "orderedList") {
            const items: RichRun[][] = [];
            for (const item of node.content ?? []) {
                const parts = paragraphsOf(item);
                if (parts.length === 0) continue;
                const joined = parts.flatMap((runs, index) => (index === 0 ? runs : [{ text: " " }, ...runs]));
                items.push(tidyRuns(joined));
            }
            if (items.length > 0) blocks.push({ t: node.type === "bulletList" ? "ul" : "ol", items });
        } else if (node.type === "horizontalRule") {
            blocks.push({ t: "hr" });
        } else {
            const runs = inlineRuns(node);
            if (runs.length > 0) blocks.push({ t: "p", runs });
        }
    }
    return { v: 1, blocks };
}
