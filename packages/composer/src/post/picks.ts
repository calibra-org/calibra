import type { PostDocument, ProductCardLayout } from "./model";

/**
 * The post's picks: the product cards a writer annotated with a note (the editor's verdict), the
 * spine of a buying guide. A reader-facing summary («انتخاب‌های ما در یک نگاه») lists them at the top
 * and each card shows its rank, so the order is the document's.
 */
export interface PostPick {
    /** The product the card shows. */
    productId: number;
    /** The writer's note, trimmed: the pick's one-line verdict. */
    note: string;
    /** The card's layout as stored. */
    layout: ProductCardLayout;
    /** The card's position among the document's top-level blocks. */
    block: number;
}

/**
 * Every top-level `productCard` with a non-empty note, in document order. Cards nested anywhere else
 * are not picks (the model only allows product cards at the top level anyway); a card without a
 * note is a plain mention, not a pick. Defensive about shape, like the other readers.
 */
export function postPicks(doc: PostDocument | null | undefined): PostPick[] {
    const content: unknown[] = Array.isArray(doc?.content) ? doc.content : [];
    const picks: PostPick[] = [];
    content.forEach((node, block) => {
        if (node === null || typeof node !== "object") return;
        const card = node as { type?: unknown; attrs?: { product_id?: unknown; note?: unknown; layout?: unknown } };
        if (card.type !== "productCard" || !card.attrs) return;
        const { product_id: productId, note, layout } = card.attrs;
        if (typeof productId !== "number" || typeof note !== "string" || note.trim() === "") return;
        picks.push({
            productId,
            note: note.trim(),
            layout: layout === "compact" ? "compact" : "horizontal",
            block,
        });
    });
    return picks;
}
