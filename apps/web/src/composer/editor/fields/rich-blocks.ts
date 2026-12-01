import {
    checkRichDoc,
    type Issue,
    RICH_TEXT_LIMITS,
    type RichBlock,
    type RichDoc,
    type RichRun,
    type RichTextField,
} from "@calibra/composer";
import { coerceLink } from "@calibra/links";

/**
 * The rich text field's block-list model (pure): a document as editable rows (a block type and its
 * plain text; a list holds one item per line) and back. The run structure the merchant cannot see
 * here (bold, italic, links that came with a preset) is KEPT for every paragraph, quote or list item
 * whose text did not change, so editing one paragraph never strips the links of another.
 */
export type BlockType = RichBlock["t"];

export const BLOCK_TYPES: readonly BlockType[] = ["h2", "h3", "p", "quote", "ul", "ol"];

export interface BlockRow {
    key: string;
    t: BlockType;
    text: string;
    /** The block as stored (its runs survive when its text is unchanged). */
    source: RichBlock | null;
}

const runsText = (runs: readonly RichRun[]) => runs.map((run) => run.text).join("");

/** The plain text a block shows in its row. */
export function blockText(block: RichBlock): string {
    if ("text" in block) return block.text;
    if ("runs" in block) return runsText(block.runs);
    return block.items.map(runsText).join("\n");
}

export function toRows(doc: RichDoc | null | undefined, key: (index: number) => string): BlockRow[] {
    return (doc?.blocks ?? []).map((block, index) => ({ key: key(index), t: block.t, text: blockText(block), source: block }));
}

/** The runs a paragraph keeps: the stored ones when its text is unchanged, else one plain run. */
function runsFor(text: string, source: RichRun[] | null): RichRun[] {
    if (source && runsText(source) === text) return source;
    return text === "" ? [] : [{ text }];
}

function sourceRuns(source: RichBlock | null): RichRun[] | null {
    return source && "runs" in source ? source.runs : null;
}

function sourceItems(source: RichBlock | null): RichRun[][] {
    return source && "items" in source ? source.items : [];
}

/** One row as a block. */
export function rowBlock(row: BlockRow): RichBlock {
    if (row.t === "h2" || row.t === "h3") return { t: row.t, text: row.text.replace(/\s*\n\s*/g, " ") };
    if (row.t === "p" || row.t === "quote") {
        const kept = sourceRuns(row.source);
        return { t: row.t, runs: runsFor(row.text.replace(/\s*\n\s*/g, " "), kept) };
    }
    const previous = sourceItems(row.source);
    const items = row.text
        .split("\n")
        .map((line) => line.replace(/\s+$/, ""))
        .filter((line) => line.trim() !== "")
        .map((line) => runsFor(line, previous.find((item) => runsText(item) === line) ?? null));
    return { t: row.t, items };
}

/** The rows as a document, checked with the package's rules: the document, or the first problem. */
export function rowsDoc(
    rows: readonly BlockRow[],
    field: Pick<RichTextField, "maxBlocks" | "maxChars">,
): { ok: true; doc: RichDoc | null } | { ok: false; issue: Issue } {
    if (rows.length === 0) return { ok: true, doc: null };
    const raw: RichDoc = { v: 1, blocks: rows.map(rowBlock) };
    const errors: Issue[] = [];
    const doc = checkRichDoc(raw, [], {
        limits: {
            maxBlocks: Math.min(field.maxBlocks, RICH_TEXT_LIMITS.maxBlocks),
            maxChars: Math.min(field.maxChars, RICH_TEXT_LIMITS.maxChars),
        },
        errors,
        link: (value, path) => {
            const coerced = coerceLink(value);
            if (coerced.ok && coerced.link) return coerced.link;
            errors.push({ code: "link_invalid", path });
            return null;
        },
    });
    if (errors[0]) return { ok: false, issue: errors[0] };
    return { ok: true, doc };
}

/** Characters in the rows (the field's `maxChars` counts them per language). */
export function rowsLength(rows: readonly BlockRow[]): number {
    return rows.reduce((sum, row) => sum + [...row.text.replace(/\n/g, "")].length, 0);
}
