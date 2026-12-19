import type {
    CalloutTone,
    CodeLanguage,
    EmbedProvider,
    PostBlock,
    PostBulletList,
    PostFlowBlock,
    PostImageSize,
    PostInline,
    PostListItem,
    PostMark,
    PostOrderedList,
    PostParagraph,
    PostTableCell,
    PostTableRow,
    PostText,
} from "@raayti/composer/post";
import type { LinkValue } from "@raayti/links";

/**
 * **LOCAL DEVELOPMENT ONLY.** Small typed builders for the demo posts' `PostDocument` bodies
 * (`dev:demo-posts`), so the content files read like the article and not like JSON. Every builder
 * returns a node of the stored shape; the seeder still runs the result through the API validator.
 */

/** Inline content: a plain string or an already-built text / break node. */
export type Inline = string | PostInline;

function inline(parts: Inline[]): PostInline[] {
    return parts.filter((part) => part !== "").map((part) => (typeof part === "string" ? { type: "text", text: part } : part));
}

function marked(text: string, marks: PostMark[]): PostText {
    return { type: "text", text, marks };
}

/** Bold text. */
export const b = (text: string): PostText => marked(text, [{ type: "bold" }]);

/** Italic text. */
export const i = (text: string): PostText => marked(text, [{ type: "italic" }]);

/** Underlined text. */
export const u = (text: string): PostText => marked(text, [{ type: "underline" }]);

/** Struck-through text (a crossed-out price, a superseded claim). */
export const s = (text: string): PostText => marked(text, [{ type: "strike" }]);

/** Inline code. */
export const code = (text: string): PostText => marked(text, [{ type: "code" }]);

/** Linked text; `null` (a target this shop does not have) leaves the text unlinked. */
export function a(text: string, link: LinkValue | null): PostText {
    return link ? marked(text, [{ type: "link", attrs: { link } }]) : { type: "text", text };
}

/** A paragraph. */
export function p(...parts: Inline[]): PostParagraph {
    const content = inline(parts);
    return content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" };
}

/** A level-2 heading. */
export const h2 = (text: string): PostBlock => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] });

/** A level-3 heading. */
export const h3 = (text: string): PostBlock => ({ type: "heading", attrs: { level: 3 }, content: [{ type: "text", text }] });

/** A level-4 heading. */
export const h4 = (text: string): PostBlock => ({ type: "heading", attrs: { level: 4 }, content: [{ type: "text", text }] });

/** A list item: a string or inline parts become its paragraph; a nested list may follow. */
export type Item = string | Inline[] | { parts: Inline[]; nested: PostBulletList | PostOrderedList };

function item(entry: Item): PostListItem {
    if (typeof entry === "string") return { type: "listItem", content: [p(entry)] };
    if (Array.isArray(entry)) return { type: "listItem", content: [p(...entry)] };
    return { type: "listItem", content: [p(...entry.parts), entry.nested] };
}

/** A bullet list. */
export const ul = (...items: Item[]): PostBulletList => ({ type: "bulletList", content: items.map(item) });

/** A numbered list. */
export const ol = (...items: Item[]): PostOrderedList => ({ type: "orderedList", content: items.map(item) });

/** A numbered list that continues an earlier one, counting from `start`. */
export const olFrom = (start: number, ...items: Item[]): PostOrderedList => ({
    type: "orderedList",
    attrs: { start },
    content: items.map(item),
});

/** A quote. */
export function quote(text: string, cite?: string): PostBlock {
    return { type: "blockquote", ...(cite ? { attrs: { cite } } : {}), content: [p(text)] };
}

/** A callout box. */
export function callout(tone: CalloutTone, title: string, ...content: PostFlowBlock[]): PostBlock {
    return { type: "callout", attrs: { tone, title }, content };
}

/** A divider. */
export const hr = (): PostBlock => ({ type: "horizontalRule" });

/** A code block; `null` leaves the language unset (shown as plain text). */
export function codeBlock(language: CodeLanguage | null, text: string): PostBlock {
    return { type: "codeBlock", ...(language ? { attrs: { language } } : {}), content: [{ type: "text", text }] };
}

/** The table of contents marker. */
export const toc = (title = "در این نوشته"): PostBlock => ({ type: "tocMarker", attrs: { title } });

function cell(type: PostTableCell["type"], text: Inline | Inline[]): PostTableCell {
    return { type, content: [p(...(Array.isArray(text) ? text : [text]))] };
}

/** A table: the first row is the header row. */
export function table(header: string[], rows: Array<Array<Inline | Inline[]>>): PostBlock {
    const head: PostTableRow = { type: "tableRow", content: header.map((text) => cell("tableHeader", text)) };
    const body: PostTableRow[] = rows.map((row) => ({ type: "tableRow", content: row.map((text) => cell("tableCell", text)) }));
    return { type: "table", content: [head, ...body] };
}

/** A media-library picture with its alt text. */
export interface DemoPicture {
    media_id: number;
    alt: string;
}

/** An image block; `null` (the shop has no picture for it) adds nothing. A small image sits at the start of the line. */
export function image(picture: DemoPicture | null, caption?: string, size: PostImageSize = "full"): PostBlock[] {
    if (!picture) return [];
    const align = size === "small" ? "start" : "center";
    return [{ type: "image", attrs: { ...picture, ...(caption ? { caption } : {}), size, align } }];
}

/** A gallery of at least two pictures (fewer adds nothing); `captions` pair with the pictures by position. */
export function gallery(pictures: DemoPicture[], layout: "grid" | "carousel" = "grid", captions: string[] = []): PostBlock[] {
    if (pictures.length < 2) return [];
    return [
        {
            type: "gallery",
            attrs: {
                items: pictures.map(({ media_id, alt }, index) => ({
                    media_id,
                    alt,
                    ...(captions[index] ? { caption: captions[index] } : {}),
                })),
                layout,
                ...(layout === "grid" ? { columns: pictures.length % 3 === 0 ? 3 : 2 } : {}),
            },
        },
    ];
}

/** A video embed (Aparat or YouTube) by its id, with an optional caption and start second. */
export function embed(provider: EmbedProvider, id: string, caption?: string, start?: number): PostBlock {
    return { type: "embed", attrs: { provider, id, ...(caption ? { caption } : {}), ...(start ? { start } : {}) } };
}

/** A product card; `undefined` (no product for it) adds nothing. A horizontal card with a note is one of the post's picks. */
export function productCard(
    productId: number | undefined,
    note?: string,
    layout: "horizontal" | "compact" = "horizontal",
): PostBlock[] {
    if (productId === undefined) return [];
    return [{ type: "productCard", attrs: { product_id: productId, layout, ...(note ? { note } : {}) } }];
}

/** A hand-picked product grid (2–8 products); fewer than two adds nothing. */
export function productGrid(productIds: number[], title: string, columns: 2 | 3 | 4 = 3): PostBlock[] {
    const ids = [...new Set(productIds)].slice(0, 8);
    if (ids.length < 2) return [];
    return [{ type: "productGrid", attrs: { source: "manual", product_ids: ids, columns, title } }];
}

/** A product grid read from a collection, or the hand-picked `fallback` when the shop has no collection. */
export function collectionGrid(collectionId: number | null, fallback: number[], title: string): PostBlock[] {
    if (collectionId === null) return productGrid(fallback, title, 4);
    return [{ type: "productGrid", attrs: { source: "collection", collection_id: collectionId, limit: 8, columns: 4, title } }];
}

/** A call-to-action button; `null` (a target this shop does not have) adds nothing. */
export function button(label: string, link: LinkValue | null, variant: "primary" | "secondary" = "primary"): PostBlock[] {
    if (!link) return [];
    return [{ type: "button", attrs: { label, link, variant, align: "center" } }];
}
