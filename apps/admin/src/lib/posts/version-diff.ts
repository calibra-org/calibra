import { type AnyNode, children, textOf } from "./post-text";

/**
 * The versions sheet's block diff (blog spec §5.3), pure: the API's `diffPostBlocks` steps turned
 * into what the sheet draws. Unchanged blocks collapse into one «n بلوک بدون تغییر» line; added,
 * removed and changed blocks are summarized as a kind and a line of text (no word-level diff in v1).
 */

/** One step of the API's block diff (`AdminPostBlockDiff`). */
export interface BlockDiffStep {
    kind: "same" | "changed" | "removed" | "added";
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
}

export type BlockKind =
    | "paragraph"
    | "heading"
    | "list"
    | "blockquote"
    | "horizontalRule"
    | "codeBlock"
    | "table"
    | "image"
    | "callout"
    | "embed"
    | "gallery"
    | "productCard"
    | "productGrid"
    | "button"
    | "tocMarker"
    | "other";

export interface BlockSummary {
    kind: BlockKind;
    /** The heading level, for a heading. */
    level?: number;
    /** The block's text (or its alt text, label, caption), spaces collapsed and cut; `""` when it has none. */
    text: string;
    /** Pictures in a gallery, products in a manual grid, rows in a table. */
    count?: number;
}

export type DiffRow =
    | { kind: "same"; count: number }
    | { kind: "added"; block: BlockSummary }
    | { kind: "removed"; block: BlockSummary }
    | { kind: "changed"; before: BlockSummary; after: BlockSummary };

/** A summary's text is cut here: the sheet shows a line or two, never a whole long paragraph. */
export const SUMMARY_MAX_CHARS = 280;

const KINDS: Record<string, BlockKind> = {
    paragraph: "paragraph",
    heading: "heading",
    bulletList: "list",
    orderedList: "list",
    blockquote: "blockquote",
    horizontalRule: "horizontalRule",
    codeBlock: "codeBlock",
    table: "table",
    image: "image",
    callout: "callout",
    embed: "embed",
    gallery: "gallery",
    productCard: "productCard",
    productGrid: "productGrid",
    button: "button",
    tocMarker: "tocMarker",
};

function cut(text: string): string {
    const squashed = text.replace(/\s+/g, " ").trim();
    const chars = Array.from(squashed);
    return chars.length <= SUMMARY_MAX_CHARS
        ? squashed
        : `${chars
              .slice(0, SUMMARY_MAX_CHARS - 1)
              .join("")
              .trimEnd()}…`;
}

function attr(block: AnyNode, name: string): string {
    const value = block.attrs?.[name];
    return typeof value === "string" ? value : "";
}

/** A top-level block as one kind and one line of text. */
export function summarizeBlock(raw: Record<string, unknown> | undefined): BlockSummary {
    const block = (raw ?? {}) as AnyNode;
    const kind = KINDS[String(block.type)] ?? "other";
    switch (kind) {
        case "heading":
            return { kind, level: Number(block.attrs?.level ?? 2), text: cut(textOf(block)) };
        case "image":
            return { kind, text: cut(attr(block, "caption") || attr(block, "alt")) };
        case "gallery": {
            const items = Array.isArray(block.attrs?.items) ? block.attrs.items : [];
            return { kind, text: "", count: items.length };
        }
        case "embed":
            return { kind, text: cut(attr(block, "caption") || attr(block, "provider")) };
        case "productGrid": {
            const ids = Array.isArray(block.attrs?.product_ids) ? block.attrs.product_ids : [];
            return {
                kind,
                text: cut(attr(block, "title")),
                count: block.attrs?.source === "collection" ? undefined : ids.length,
            };
        }
        case "productCard":
            return { kind, text: cut(attr(block, "note")) };
        case "button":
            return { kind, text: cut(attr(block, "label")) };
        case "tocMarker":
            return { kind, text: cut(attr(block, "title")) };
        case "callout":
            return { kind, text: cut(attr(block, "title") ? `${attr(block, "title")} ${textOf(block)}` : textOf(block)) };
        case "table":
            return { kind, text: cut(textOf(block)), count: children(block).length };
        case "horizontalRule":
            return { kind, text: "" };
        default:
            return { kind, text: cut(textOf(block)) };
    }
}

/** The diff as rows to draw: runs of unchanged blocks become one `same` row with their count. */
export function diffRows(steps: readonly BlockDiffStep[]): DiffRow[] {
    const rows: DiffRow[] = [];
    for (const step of steps) {
        if (step.kind === "same") {
            const last = rows.at(-1);
            if (last?.kind === "same") last.count += 1;
            else rows.push({ kind: "same", count: 1 });
        } else if (step.kind === "added") {
            rows.push({ kind: "added", block: summarizeBlock(step.after) });
        } else if (step.kind === "removed") {
            rows.push({ kind: "removed", block: summarizeBlock(step.before) });
        } else {
            rows.push({ kind: "changed", before: summarizeBlock(step.before), after: summarizeBlock(step.after) });
        }
    }
    return rows;
}

/** How many blocks were added, removed and changed (the sheet's summary line). */
export function diffTally(steps: readonly BlockDiffStep[]): { added: number; removed: number; changed: number } {
    const tally = { added: 0, removed: 0, changed: 0 };
    for (const step of steps) if (step.kind !== "same") tally[step.kind] += 1;
    return tally;
}

/** A version's word count against the one before it (`null` for the first version). */
export function wordDelta(words: number, previousWords: number | null): number | null {
    return previousWords === null ? null : words - previousWords;
}
