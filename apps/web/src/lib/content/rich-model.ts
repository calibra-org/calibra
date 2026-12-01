import type { LocalizedRich, RichBlock, RichDoc, RichRun } from "@calibra/composer";

/**
 * Pure helpers behind the template-neutral rich-text renderer (`rich-text.tsx`): which locale's
 * document a page shows, the anchors of its headings, and the table of contents. Heading anchors are
 * derived here and never stored (`{prefix}h-{index}`, `index` = the block's position), so two rich
 * text sections on one page stay unique through their prefix.
 */

/** The document a shopper reads in `locale`: the locale's own, else the Persian one (marked `fallback`). */
export function richDocFor(value: unknown, locale: string): { doc: RichDoc; locale: "fa" | "en"; fallback: boolean } | null {
    if (!value || typeof value !== "object") return null;
    const rich = value as LocalizedRich;
    const own = locale === "en" ? rich.en : rich.fa;
    if (isRichDoc(own) && own.blocks.length > 0) return { doc: own, locale: locale === "en" ? "en" : "fa", fallback: false };
    if (locale === "en" && isRichDoc(rich.fa) && rich.fa.blocks.length > 0) return { doc: rich.fa, locale: "fa", fallback: true };
    return null;
}

function isRichDoc(value: unknown): value is RichDoc {
    return !!value && typeof value === "object" && Array.isArray((value as RichDoc).blocks);
}

/** The anchor of the heading at `index` (`{prefix}h-{index}`). */
export function headingAnchor(prefix: string, index: number): string {
    return `${prefix}h-${index}`;
}

export interface TocEntry {
    id: string;
    text: string;
}

/** The table of contents: every non-empty level-2 heading, in order, with its anchor. */
export function richToc(doc: RichDoc, prefix: string): TocEntry[] {
    return doc.blocks.flatMap((block, index) =>
        block.t === "h2" && block.text.trim() !== "" ? [{ id: headingAnchor(prefix, index), text: block.text }] : [],
    );
}

/** Whether a block has text (empty paragraphs and headings are skipped when rendering; a divider has none). */
export function blockHasText(block: RichBlock): boolean {
    if ("text" in block) return block.text.trim() !== "";
    if ("runs" in block) return runsHaveText(block.runs);
    if ("items" in block) return block.items.some(runsHaveText);
    return false;
}

/** Whether a block renders: a block with text, or a section divider. */
export function blockShows(block: RichBlock): boolean {
    return block.t === "hr" || blockHasText(block);
}

function runsHaveText(runs: readonly RichRun[]): boolean {
    return runs.some((run) => run.text.trim() !== "");
}
