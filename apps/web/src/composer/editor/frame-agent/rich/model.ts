import { checkRichDoc, type Issue, RICH_TEXT_LIMITS, type RichDoc, richFromProseMirror, richPlainText } from "@calibra/composer";
import { coerceLink } from "@calibra/links";

import type { RichRule } from "../../protocol";

/**
 * The in-place writer's model (pure): which document a language shows, what the writer's
 * ProseMirror JSON becomes (checked with the package's rules, exactly what the shell and the API
 * will accept), and the counts the writer shows.
 */

function isRichDoc(value: unknown): value is RichDoc {
    return !!value && typeof value === "object" && Array.isArray((value as RichDoc).blocks);
}

/** A language's own document in a stored `rich_text` value (no fallback: the writer writes this language). */
export function ownDoc(value: unknown, locale: string): RichDoc | null {
    if (!value || typeof value !== "object") return null;
    const doc = (value as Record<string, unknown>)[locale === "en" ? "en" : "fa"];
    return isRichDoc(doc) && doc.blocks.length > 0 ? doc : null;
}

/** `value` with `locale`'s document replaced (`null` removes it; nothing left → `null`). */
export function withLocaleDoc(value: unknown, locale: string, doc: RichDoc | null): Record<string, RichDoc> | null {
    const out: Record<string, RichDoc> = {};
    if (value && typeof value === "object") {
        for (const [key, entry] of Object.entries(value as Record<string, unknown>)) if (isRichDoc(entry)) out[key] = entry;
    }
    const own = locale === "en" ? "en" : "fa";
    if (doc) out[own] = doc;
    else delete out[own];
    return Object.keys(out).length > 0 ? out : null;
}

export interface RichCounts {
    /** Characters as the field's cap counts them (line breaks between blocks excluded). */
    chars: number;
    /** Words: runs of non-space characters (a ZWNJ joins the parts of one Persian word). */
    words: number;
    blocks: number;
}

export function richCounts(doc: RichDoc | null): RichCounts {
    if (!doc) return { chars: 0, words: 0, blocks: 0 };
    const text = richPlainText(doc);
    return {
        chars: [...text.replace(/\n/g, "")].length,
        words: text.match(/\S+/gu)?.length ?? 0,
        blocks: doc.blocks.length,
    };
}

export interface WriterOutput {
    /** The canonical document (`null`: nothing written), or `null` with an `issue`. */
    doc: RichDoc | null;
    issue: Issue | null;
    counts: RichCounts;
}

/** The caps that apply: the field's, never above the package's hard caps. */
export function effectiveLimits(rule: Pick<RichRule, "maxBlocks" | "maxChars">): { maxBlocks: number; maxChars: number } {
    return {
        maxBlocks: Math.min(rule.maxBlocks, RICH_TEXT_LIMITS.maxBlocks),
        maxChars: Math.min(rule.maxChars, RICH_TEXT_LIMITS.maxChars),
    };
}

/**
 * The writer's ProseMirror JSON as the stored document. Counts come from the raw conversion, so an
 * over-long text still shows how far over it is.
 */
export function writerOutput(json: unknown, rule: Pick<RichRule, "maxBlocks" | "maxChars">): WriterOutput {
    const raw = richFromProseMirror(json);
    const counts = richCounts(raw);
    const errors: Issue[] = [];
    const doc = checkRichDoc(raw, [], {
        limits: effectiveLimits(rule),
        errors,
        link: (value, path) => {
            const coerced = coerceLink(value);
            if (coerced.ok && coerced.link) return coerced.link;
            errors.push({ code: "link_invalid", path });
            return null;
        },
    });
    return { doc: errors.length > 0 ? null : doc, issue: errors[0] ?? null, counts };
}

/** Structural equality of plain JSON (key order ignored: the API's JSON storage reorders keys). */
export function sameJson(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
        const other = b as unknown[];
        return a.length === other.length && a.every((item, index) => sameJson(item, other[index]));
    }
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = Object.keys(left).filter((key) => left[key] !== undefined);
    if (keys.length !== Object.keys(right).filter((key) => right[key] !== undefined).length) return false;
    return keys.every((key) => sameJson(left[key], right[key]));
}

/** The slash menu's choices, in order. */
export const BLOCK_CHOICES = ["p", "h2", "h3", "ul", "ol", "quote", "hr"] as const;
export type BlockChoice = (typeof BLOCK_CHOICES)[number];

/** Words that find a choice whatever the interface language (`/h2`, `/list`, `/-`). */
const ALIASES: Record<BlockChoice, string[]> = {
    p: ["p", "text", "paragraph"],
    h2: ["h2", "heading", "title", "##"],
    h3: ["h3", "subheading", "###"],
    ul: ["ul", "list", "bullet", "-", "*"],
    ol: ["ol", "numbered", "number", "1."],
    quote: ["quote", "blockquote", ">"],
    hr: ["hr", "divider", "line", "---"],
};

/** The choices a slash query matches (label or alias, case-insensitive; an empty query shows all). */
export function filterChoices(query: string, label: (choice: BlockChoice) => string): BlockChoice[] {
    const q = query.trim().toLocaleLowerCase();
    if (q === "") return [...BLOCK_CHOICES];
    return BLOCK_CHOICES.filter(
        (choice) => label(choice).toLocaleLowerCase().includes(q) || ALIASES[choice].some((alias) => alias.startsWith(q)),
    );
}
