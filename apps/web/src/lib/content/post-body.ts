import {
    codeLanguageName,
    embedPageUrl,
    embedSrc,
    POST_DEFAULTS,
    postCollectionIds,
    postHeadings,
    postPicks,
    postProductMentions,
} from "@raayti/composer/post";
import type {
    CalloutTone,
    EmbedProvider,
    GalleryColumns,
    GalleryLayout,
    PostBlock,
    PostDocument,
    PostFlowBlock,
    PostImageAlign,
    PostImageSize,
    PostInline,
    PostListItem,
    PostMark,
    PostTableRow,
    ProductCardLayout,
    ProductGridColumns,
    ButtonAlign,
    ButtonVariant,
} from "@raayti/composer/post";
import type { LinkValue } from "@raayti/links";
import { createElement, Fragment, type ReactNode } from "react";

/**
 * A blog post body (`PostDocument`, blog spec §6.8) as React, for every template. The document is
 * structured JSON validated by the API, never HTML: text renders as React text nodes, marks as
 * elements, and every block that needs the template's own look (images, video, galleries, product
 * blocks, buttons, callouts, the table of contents) is drawn by a renderer the template passes in.
 * Unknown nodes render nothing (the validator never lets one through; this is defensive). No
 * `dangerouslySetInnerHTML`.
 *
 * Tailwind scans each template's own folders only, so the classes come from the template
 * ({@link PostBodyClasses}). Written with `createElement` (no JSX) so the unit tests render it under
 * Node's type stripping.
 */

/** The refs a post payload carries (`StorefrontPost.refs`, the Composer's resolved refs shape). */
export interface PostBodyRefs {
    media: Record<string, { url: string; width: number | null; height: number | null; mime: string | null }>;
    collections: Record<string, { id: number; slug: string; title: string }>;
}

/** Live product data for the body's product blocks, read from the catalog when the page renders (never stored). */
export interface PostProducts<P> {
    /** Cards and hand-picked grids: product id → product. A missing id (unpublished, deleted) renders nothing. */
    byId: Readonly<Record<number, P>>;
    /** Collection grids: collection id → its products in the collection's order. */
    byCollection: Readonly<Record<number, readonly P[]>>;
}

/**
 * The ids the page loader reads for {@link PostProducts}: cards, manual grids and text links to a
 * product (the post's «products in this post» list), and collection grids with their largest limit.
 */
export function postProductNeeds(doc: PostDocument | null | undefined): {
    productIds: number[];
    collections: { id: number; limit: number }[];
} {
    const limits = new Map<number, number>();
    for (const block of doc?.content ?? []) {
        if (block.type !== "productGrid" || block.attrs.source !== "collection" || !block.attrs.collection_id) continue;
        const limit = block.attrs.limit ?? POST_DEFAULTS.productGridLimit;
        limits.set(block.attrs.collection_id, Math.max(limits.get(block.attrs.collection_id) ?? 0, limit));
    }
    return {
        productIds: postProductMentions(doc),
        collections: postCollectionIds(doc).flatMap((id) => (limits.has(id) ? [{ id, limit: limits.get(id)! }] : [])),
    };
}

export interface PostBodyClasses {
    root?: string;
    p?: string;
    /**
     * The opening paragraph (the lede), used instead of `p` for the first top-level paragraph when it
     * comes before every heading and runs at least {@link LEDE_MIN_CHARS} characters.
     */
    lede?: string;
    /**
     * A wrapper around an anchored H2 / H3 and its «#» link, so the link sits beside the heading and
     * stays out of its accessible name. Without it the link is rendered inside the heading.
     */
    headingWrap?: string;
    h2?: string;
    h3?: string;
    h4?: string;
    /** The hover «#» link inside an H2 / H3 (no anchor link without it). */
    anchor?: string;
    ul?: string;
    ol?: string;
    li?: string;
    quote?: string;
    cite?: string;
    hr?: string;
    /** A code block's frame (`<figure dir="ltr">`) around its label and its `<pre>`. */
    codeBlock?: string;
    /** The language label on a code block's top edge (only when the block names a language). */
    codeLabel?: string;
    /** The code itself: monospace, left to right, scrolled sideways (focusable, so keyboards can scroll it). */
    pre?: string;
    /** Inline code (a `code` mark). */
    code?: string;
    /** Added to inline code of at most {@link SHORT_CODE_CHARS} characters (kept on one line). */
    codeShort?: string;
    /** Added to longer inline code (allowed to break anywhere, so it never pushes the column wide). */
    codeLong?: string;
    /** The horizontally scrollable region around a table. */
    tableWrap?: string;
    table?: string;
    th?: string;
    td?: string;
    /** Added to every body cell of a numeric column ({@link numericColumns}): a number, a price or a measure. */
    tdNumeric?: string;
    /** Added to the header cell of a numeric column, so the header lines up with its numbers. */
    thNumeric?: string;
    link?: string;
    strong?: string;
    em?: string;
    u?: string;
    s?: string;
    alignCenter?: string;
    alignEnd?: string;
}

/** A resolved image of the body: the media row plus the block's own attributes. */
export interface PostBodyImage {
    mediaId: number;
    url: string;
    width: number | null;
    height: number | null;
    alt: string;
    caption?: string;
    size: PostImageSize;
    align: PostImageAlign;
    /** The first image near the top of the post: load it eagerly. */
    priority: boolean;
}

export interface PostBodyGalleryItem {
    mediaId: number;
    url: string;
    width: number | null;
    height: number | null;
    alt: string;
    caption?: string;
}

export interface PostBodyRenderers<P> {
    /** An internal link (`ShopLink`) or, with `external`, an outside address (`rel="nofollow noopener"`). */
    renderLink(props: { href: string; external: boolean; className?: string; children: ReactNode; key: string }): ReactNode;
    renderImage(props: { image: PostBodyImage; key: string }): ReactNode;
    renderCallout(props: { tone: CalloutTone; title?: string; children: ReactNode; key: string }): ReactNode;
    /**
     * A video: `src` is the only iframe source a post may use (it autoplays: a player loads only behind
     * a play button the shopper pressed), `pageUrl` the provider's own page.
     */
    renderEmbed(props: {
        provider: EmbedProvider;
        id: string;
        src: string;
        pageUrl: string;
        caption?: string;
        key: string;
    }): ReactNode;
    renderGallery(props: {
        items: PostBodyGalleryItem[];
        layout: GalleryLayout;
        columns: GalleryColumns;
        key: string;
    }): ReactNode;
    /**
     * A product card. `pick` is set when the card is one of the post's live picks ({@link postLivePicks}):
     * its 1-based rank among them, how many there are and the anchor id the summary links to.
     */
    renderProductCard(props: {
        product: P;
        layout: ProductCardLayout;
        note?: string;
        pick?: PostBodyPick;
        key: string;
    }): ReactNode;
    renderProductGrid(props: {
        products: readonly P[];
        columns: ProductGridColumns;
        title?: string;
        /** A collection grid's collection (its «see all» link). */
        collection?: { id: number; slug: string; title: string };
        key: string;
    }): ReactNode;
    renderButton(props: {
        label: string;
        href: string;
        external: boolean;
        variant: ButtonVariant;
        align: ButtonAlign;
        key: string;
    }): ReactNode;
    renderToc(props: { entries: PostTocEntry[]; title?: string; key: string }): ReactNode;
    /**
     * A code block, when the template draws its own frame (a header row with a copy button). Without
     * it the walker renders `<figure dir="ltr">` with the `codeBlock` / `codeLabel` / `pre` classes.
     */
    renderCode?(props: {
        /** The language's display name («TypeScript»), absent for plain text. */
        language?: string;
        text: string;
        key: string;
    }): ReactNode;
}

/** A live pick's place in the post (see {@link postLivePicks}). */
export interface PostBodyPick {
    rank: number;
    count: number;
    /** The card's element id (`{anchorPrefix}pick-{rank}`). */
    id: string;
}

export interface PostTocEntry {
    id: string;
    text: string;
    level: 2 | 3;
}

export interface PostBodyProps<P> extends PostBodyRenderers<P> {
    doc: PostDocument;
    refs: PostBodyRefs;
    products: PostProducts<P>;
    /** The language the document is written in (its `dir` and `lang` are the caller's). */
    locale: string;
    classes: PostBodyClasses;
    /** A stored link as the URL a shopper opens, or `null` when its target is missing or not live. */
    hrefOf: (link: LinkValue) => string | null;
    /** Prefix of the heading anchors (`{prefix}h-{index}`, the index among the H2 / H3 headings). */
    anchorPrefix: string;
    /** The table region's accessible name («جدول»). */
    tableLabel: string;
    /** The hover anchor's accessible name, with `{heading}` replaced («پیوند به …»). */
    anchorLabel?: (heading: string) => string;
    /**
     * Rendered right after the lede, or before the first heading when the post has no lede, or first
     * when it has neither (the bazaar's picks summary).
     */
    intro?: ReactNode;
    /**
     * Whether a picture near the top may load with priority. `false` when a cover above the body is
     * already the page's priority image, so the two never compete.
     */
    eagerImage: boolean;
}

/** How many top-level blocks count as "near the top" for an eager first image. */
const EAGER_IMAGE_BLOCKS = 3;

/** The shortest opening paragraph set as a lede: a one-line opener reads better as plain text. */
export const LEDE_MIN_CHARS = 60;

/** Inline code up to this length never wraps (a command, a key name); longer code may break anywhere. */
export const SHORT_CODE_CHARS = 24;

/**
 * A table cell that holds a number, a price or a measure: Latin or Persian digits with separators,
 * an optional sign, range dash, percent or times sign, and at most one trailing unit word. Such a
 * cell is set tabular, end-aligned and unbroken.
 */
const NUMERIC_CELL =
    /^[+\-−]?[\d۰-۹٬,.٫/\s%٪×xX\-–]*[\d۰-۹][\d۰-۹٬,.٫/\s%٪×xX\-–]*\s*(?:(?:میلیون|هزار)\s*)?(تومان|ریال|ساعت|دقیقه|ثانیه|گرم|کیلوگرم|اینچ|میلی‌متر|سانتی‌متر|وات|mAh|GB|TB|MB|Hz|kHz|W|g|kg|mm|ms|h)?$/u;

/** Whether a table cell's text is a number, a price or a measure (see {@link NUMERIC_CELL}). */
export function isNumericCell(text: string): boolean {
    const trimmed = text.replace(/\s+/g, " ").trim();
    return trimmed !== "" && NUMERIC_CELL.test(trimmed);
}

/** One table cell as {@link numericColumns} reads it. */
export interface TableCellText {
    header: boolean;
    text: string;
    /** Columns the cell spans (`colspan`, at least 1). */
    span: number;
    /** Rows the cell spans (`rowspan`, at least 1; absent = 1). */
    rowSpan?: number;
}

/** A cell that says nothing either way (empty, or a dash for "none"): it neither makes nor breaks a numeric column. */
const NEUTRAL_CELL = /^[\s—–-]*$/u;

/**
 * The column each cell starts in, by row: a cell takes the first column not already held by a cell
 * above it (`rowspan`) and holds `span` columns, so a row under a tall cell is read from the right
 * column, the way the browser lays the table out.
 */
export function tableCellColumns(rows: readonly (readonly Pick<TableCellText, "span" | "rowSpan">[])[]): number[][] {
    /** Columns still held by a cell from a row above: column → rows left. */
    const held = new Map<number, number>();
    return rows.map((row) => {
        const taken = new Set([...held].flatMap(([column, left]) => (left > 0 ? [column] : [])));
        let column = 0;
        const starts = row.map((cell) => {
            while (taken.has(column)) column += 1;
            const start = column;
            const span = Math.max(1, cell.span);
            const rowSpan = Math.max(1, cell.rowSpan ?? 1);
            for (let index = 0; index < span; index += 1) {
                if (rowSpan > 1) held.set(start + index, rowSpan);
                taken.add(start + index);
            }
            column = start + span;
            return start;
        });
        for (const [key, left] of held) held.set(key, left - 1);
        return starts;
    });
}

/**
 * The columns of a table whose body cells are all numbers, prices or measures ({@link isNumericCell}),
 * by index; empty and dash cells are ignored, cells spanning several columns never count, and a
 * column needs at least one number. Such a column is set tabular and end-aligned, its header too.
 * Column indexes follow the table's real layout ({@link tableCellColumns}), `rowspan` included.
 */
export function numericColumns(rows: readonly (readonly TableCellText[])[]): Set<number> {
    const verdict = new Map<number, boolean>();
    const columns = tableCellColumns(rows);
    rows.forEach((row, rowIndex) => {
        row.forEach((cell, cellIndex) => {
            if (!cell.header && cell.span === 1 && !NEUTRAL_CELL.test(cell.text)) {
                const column = columns[rowIndex]![cellIndex]!;
                verdict.set(column, (verdict.get(column) ?? true) && isNumericCell(cell.text));
            }
        });
    });
    return new Set([...verdict].flatMap(([column, numeric]) => (numeric ? [column] : [])));
}

/** The post's picks whose product is live, each with its rank among them (for {@link PostBodyPick}). */
export function postLivePicks<P>(
    doc: PostDocument | null | undefined,
    products: PostProducts<P>,
    anchorPrefix = "",
): (PostBodyPick & { product: P; note: string; block: number })[] {
    const live = postPicks(doc).filter((pick) => products.byId[pick.productId] !== undefined);
    return live.map((pick, index) => ({
        rank: index + 1,
        count: live.length,
        id: `${anchorPrefix}pick-${index + 1}`,
        product: products.byId[pick.productId]!,
        note: pick.note,
        block: pick.block,
    }));
}

/**
 * The live products a reader meets in the body (cards, hand-picked grids and product links), each
 * once and in document order, at most `max`. Collection grids stay out: they show a collection,
 * not products the writer chose.
 */
export function postMentionedProducts<P>(doc: PostDocument | null | undefined, products: PostProducts<P>, max = 8): P[] {
    return postProductMentions(doc)
        .flatMap((id) => (products.byId[id] === undefined ? [] : [products.byId[id]!]))
        .slice(0, max);
}

/** The plain text of a list of flow blocks (a table cell, a paragraph), whitespace collapsed. */
function flowText(blocks: readonly PostFlowBlock[] | undefined): string {
    const parts: string[] = [];
    const visit = (nodes: readonly unknown[] | undefined) => {
        for (const node of nodes ?? []) {
            if (node === null || typeof node !== "object") continue;
            const typed = node as { type?: string; text?: unknown; content?: unknown[] };
            if (typed.type === "text" && typeof typed.text === "string") parts.push(typed.text);
            else if (typed.type === "hardBreak") parts.push(" ");
            else visit(typed.content);
            if (typed.type === "paragraph") parts.push(" ");
        }
    };
    visit(blocks);
    return parts.join("").replace(/\s+/g, " ").trim();
}

const h = createElement;

/** A table this wide (columns) may grow into the page's gutters (`data-wide`). */
const WIDE_TABLE_COLUMNS = 4;

/** The anchors and table of contents of a post (the same numbering as the API's and admin's `postHeadings`). */
export function postToc(doc: PostDocument, anchorPrefix: string): PostTocEntry[] {
    return postHeadings(doc).map((entry) => ({ id: `${anchorPrefix}h-${entry.index}`, text: entry.text, level: entry.level }));
}

function alignClass(align: string | undefined, classes: PostBodyClasses): string | undefined {
    if (align === "center") return classes.alignCenter;
    if (align === "end") return classes.alignEnd;
    return undefined;
}

function join(...names: (string | undefined)[]): string | undefined {
    const out = names.filter(Boolean).join(" ");
    return out === "" ? undefined : out;
}

function hasText(content: readonly PostInline[] | undefined): boolean {
    return (content ?? []).some((node) => node.type === "hardBreak" || (node.type === "text" && node.text.trim() !== ""));
}

class Renderer<P> {
    private imageSeen = false;
    private readonly anchors: Map<number, string>;
    private readonly picks: Map<number, PostBodyPick>;
    private readonly props: PostBodyProps<P>;
    /** The top-level position of the lede paragraph, or `-1`. */
    readonly lede: number;
    /** The top-level position of the first heading, or `-1`. */
    readonly firstHeading: number;

    constructor(props: PostBodyProps<P>) {
        this.props = props;
        const headings = postHeadings(props.doc);
        this.anchors = new Map(headings.map((entry) => [entry.block, `${props.anchorPrefix}h-${entry.index}`]));
        this.picks = new Map(
            postLivePicks(props.doc, props.products, props.anchorPrefix).map((pick) => [
                pick.block,
                { rank: pick.rank, count: pick.count, id: pick.id },
            ]),
        );
        const blocks: readonly PostBlock[] = Array.isArray(props.doc?.content) ? props.doc.content : [];
        this.firstHeading = blocks.findIndex((block) => block?.type === "heading" && hasText(block.content));
        const firstParagraph = blocks.findIndex((block) => block?.type === "paragraph" && hasText(block.content));
        const opener = blocks[firstParagraph];
        this.lede =
            props.classes.lede &&
            opener?.type === "paragraph" &&
            (this.firstHeading === -1 || firstParagraph < this.firstHeading) &&
            flowText([opener]).length >= LEDE_MIN_CHARS
                ? firstParagraph
                : -1;
    }

    inline(content: readonly PostInline[] | undefined, key: string): ReactNode[] {
        return (content ?? []).map((node, index) => {
            const nodeKey = `${key}.${index}`;
            if (node.type === "hardBreak") return h("br", { key: nodeKey });
            if (node.type !== "text" || typeof node.text !== "string") return null;
            return this.text(node.text, node.marks ?? [], nodeKey);
        });
    }

    private text(text: string, marks: readonly PostMark[], key: string): ReactNode {
        const { classes } = this.props;
        let node: ReactNode = text;
        const has = (type: PostMark["type"]) => marks.some((mark) => mark.type === type);
        if (has("code")) {
            const short = text.trim().length <= SHORT_CODE_CHARS;
            node = h("code", { className: join(classes.code, short ? classes.codeShort : classes.codeLong), dir: "ltr" }, node);
        }
        if (has("strike")) node = h("s", { className: classes.s }, node);
        if (has("underline")) node = h("u", { className: classes.u }, node);
        if (has("italic")) node = h("em", { className: classes.em }, node);
        if (has("bold")) node = h("strong", { className: classes.strong }, node);
        const link = marks.find((mark): mark is Extract<PostMark, { type: "link" }> => mark.type === "link");
        const href = link ? this.props.hrefOf(link.attrs.link) : null;
        if (link && href) {
            return this.props.renderLink({
                href,
                external: link.attrs.link.kind === "url",
                className: classes.link,
                children: node,
                key,
            });
        }
        return h(Fragment, { key }, node);
    }

    flow(blocks: readonly PostFlowBlock[] | undefined, key: string): ReactNode[] {
        return (blocks ?? []).map((block, index) => this.flowBlock(block, `${key}.${index}`));
    }

    private flowBlock(block: PostFlowBlock, key: string, lede = false): ReactNode {
        const { classes } = this.props;
        switch (block.type) {
            case "paragraph":
                if (!hasText(block.content)) return null;
                return h(
                    "p",
                    { key, className: join(lede ? classes.lede : classes.p, alignClass(block.attrs?.textAlign, classes)) },
                    ...this.inline(block.content, key),
                );
            case "bulletList":
                return h("ul", { key, className: classes.ul }, ...this.items(block.content, key));
            case "orderedList":
                return h(
                    "ol",
                    {
                        key,
                        className: classes.ol,
                        start: block.attrs?.start && block.attrs.start > 1 ? block.attrs.start : undefined,
                    },
                    ...this.items(block.content, key),
                );
            default:
                return null;
        }
    }

    private items(items: readonly PostListItem[] | undefined, key: string): ReactNode[] {
        return (items ?? []).map((item, index) =>
            h("li", { key: `${key}.${index}`, className: this.props.classes.li }, ...this.flow(item.content, `${key}.${index}`)),
        );
    }

    private rows(rows: readonly PostTableRow[] | undefined, key: string): ReactNode[] {
        const { classes } = this.props;
        const span = (cell: PostTableRow["content"][number]) => Math.max(1, cell.attrs?.colspan ?? 1);
        const cells = (rows ?? []).map((row) =>
            (row.content ?? []).map((cell) => ({
                header: cell.type === "tableHeader",
                text: flowText(cell.content),
                span: span(cell),
                rowSpan: Math.max(1, cell.attrs?.rowspan ?? 1),
            })),
        );
        const numeric = numericColumns(cells);
        const columns = tableCellColumns(cells);
        return (rows ?? []).map((row, rowIndex) =>
            h(
                "tr",
                { key: `${key}.${rowIndex}` },
                ...(row.content ?? []).map((cell, cellIndex) => {
                    const cellKey = `${key}.${rowIndex}.${cellIndex}`;
                    const header = cell.type === "tableHeader";
                    const inNumeric = span(cell) === 1 && numeric.has(columns[rowIndex]![cellIndex]!);
                    return h(
                        header ? "th" : "td",
                        {
                            key: cellKey,
                            className: header
                                ? join(classes.th, inNumeric ? classes.thNumeric : undefined)
                                : join(classes.td, inNumeric ? classes.tdNumeric : undefined),
                            colSpan: cell.attrs?.colspan && cell.attrs.colspan > 1 ? cell.attrs.colspan : undefined,
                            rowSpan: cell.attrs?.rowspan && cell.attrs.rowspan > 1 ? cell.attrs.rowspan : undefined,
                            scope: header ? "col" : undefined,
                        },
                        ...this.flow(cell.content, cellKey),
                    );
                }),
            ),
        );
    }

    block(block: PostBlock, position: number): ReactNode {
        const { classes, refs, products } = this.props;
        const key = String(position);
        switch (block.type) {
            case "paragraph":
                return this.flowBlock(block, key, position === this.lede);
            case "bulletList":
            case "orderedList":
                return this.flowBlock(block, key);
            case "heading": {
                if (!hasText(block.content)) return null;
                const level = block.attrs?.level === 3 || block.attrs?.level === 4 ? block.attrs.level : 2;
                const id = this.anchors.get(position);
                const anchor =
                    id && classes.anchor
                        ? h(
                              "a",
                              {
                                  key: "anchor",
                                  href: `#${id}`,
                                  className: classes.anchor,
                                  "aria-label": this.props.anchorLabel?.(headingText(block.content)),
                              },
                              "#",
                          )
                        : null;
                const className = join(classes[`h${level}`], alignClass(block.attrs?.textAlign, classes));
                if (anchor && classes.headingWrap) {
                    return h(
                        "div",
                        { key, className: classes.headingWrap },
                        h(`h${level}`, { key: "heading", id, className }, ...this.inline(block.content, key)),
                        anchor,
                    );
                }
                return h(`h${level}`, { key, id, className }, ...this.inline(block.content, key), anchor);
            }
            case "blockquote": {
                const cite = block.attrs?.cite?.trim();
                return h(
                    "blockquote",
                    { key, className: classes.quote },
                    ...this.flow(block.content, key),
                    cite ? h("footer", { key: "cite", className: classes.cite }, cite) : null,
                );
            }
            case "horizontalRule":
                return h("hr", { key, className: classes.hr });
            case "codeBlock": {
                const text = (block.content ?? []).map((node) => (node.type === "text" ? node.text : "")).join("");
                if (text === "") return null;
                const language = codeLanguageName(block.attrs?.language);
                if (this.props.renderCode) return this.props.renderCode({ key, language: language || undefined, text });
                return h(
                    "figure",
                    { key, dir: "ltr", className: classes.codeBlock },
                    language ? h("figcaption", { className: classes.codeLabel }, language) : null,
                    h(
                        "pre",
                        { tabIndex: 0, className: classes.pre },
                        h("code", { "data-language": language ? block.attrs?.language : undefined }, text),
                    ),
                );
            }
            case "table": {
                const rows = block.content ?? [];
                const columns = Math.max(
                    0,
                    ...rows.map((row) =>
                        (row.content ?? []).reduce((sum, cell) => sum + Math.max(1, cell.attrs?.colspan ?? 1), 0),
                    ),
                );
                const headers = (rows[0]?.content ?? [])
                    .filter((cell) => cell.type === "tableHeader")
                    .map((cell) => flowText(cell.content))
                    .filter((text) => text !== "");
                const label =
                    headers.length > 0
                        ? `${this.props.tableLabel}: ${headers.join(this.props.locale === "fa" ? "، " : ", ")}`
                        : this.props.tableLabel;
                return h(
                    "div",
                    {
                        key,
                        role: "region",
                        "aria-label": label,
                        tabIndex: 0,
                        className: classes.tableWrap,
                        "data-wide": columns >= WIDE_TABLE_COLUMNS ? "" : undefined,
                    },
                    h("table", { className: classes.table }, h("tbody", null, ...this.rows(rows, key))),
                );
            }
            case "image": {
                const media = refs.media[String(block.attrs.media_id)];
                if (!media) return null;
                const priority = this.props.eagerImage && !this.imageSeen && position < EAGER_IMAGE_BLOCKS;
                this.imageSeen = true;
                return this.props.renderImage({
                    key,
                    image: {
                        mediaId: block.attrs.media_id,
                        url: media.url,
                        width: media.width,
                        height: media.height,
                        alt: block.attrs.alt ?? "",
                        caption: block.attrs.caption || undefined,
                        size: block.attrs.size,
                        align: block.attrs.align,
                        priority,
                    },
                });
            }
            case "callout":
                return this.props.renderCallout({
                    key,
                    tone: block.attrs.tone,
                    title: block.attrs.title?.trim() || undefined,
                    children: this.flow(block.content, key),
                });
            case "embed":
                return this.props.renderEmbed({
                    key,
                    provider: block.attrs.provider,
                    id: block.attrs.id,
                    src: embedSrc(block.attrs.provider, block.attrs.id, block.attrs.start, true),
                    pageUrl: embedPageUrl(block.attrs.provider, block.attrs.id),
                    caption: block.attrs.caption || undefined,
                });
            case "gallery": {
                const items = (block.attrs.items ?? []).flatMap((item) => {
                    const media = refs.media[String(item.media_id)];
                    return media
                        ? [
                              {
                                  mediaId: item.media_id,
                                  url: media.url,
                                  width: media.width,
                                  height: media.height,
                                  alt: item.alt ?? "",
                                  caption: item.caption || undefined,
                              },
                          ]
                        : [];
                });
                if (items.length === 0) return null;
                return this.props.renderGallery({
                    key,
                    items,
                    layout: block.attrs.layout,
                    columns: block.attrs.columns ?? POST_DEFAULTS.galleryColumns,
                });
            }
            case "productCard": {
                const product = products.byId[block.attrs.product_id];
                if (product === undefined) return null;
                return this.props.renderProductCard({
                    key,
                    product,
                    layout: block.attrs.layout,
                    note: block.attrs.note?.trim() || undefined,
                    pick: this.picks.get(position),
                });
            }
            case "productGrid": {
                const title = block.attrs.title?.trim() || undefined;
                if (block.attrs.source === "collection") {
                    const id = block.attrs.collection_id;
                    const collection = id ? refs.collections[String(id)] : undefined;
                    const list = (id ? (products.byCollection[id] ?? []) : []).slice(
                        0,
                        block.attrs.limit ?? POST_DEFAULTS.productGridLimit,
                    );
                    if (list.length === 0) return null;
                    return this.props.renderProductGrid({ key, products: list, columns: block.attrs.columns, title, collection });
                }
                const list = (block.attrs.product_ids ?? []).flatMap((id) => {
                    const product = products.byId[id];
                    return product === undefined ? [] : [product];
                });
                if (list.length === 0) return null;
                return this.props.renderProductGrid({ key, products: list, columns: block.attrs.columns, title });
            }
            case "button": {
                const label = block.attrs.label?.trim();
                const href = block.attrs.link ? this.props.hrefOf(block.attrs.link) : null;
                if (!label || !href) return null;
                return this.props.renderButton({
                    key,
                    label,
                    href,
                    external: block.attrs.link?.kind === "url",
                    variant: block.attrs.variant,
                    align: block.attrs.align,
                });
            }
            case "tocMarker": {
                const entries = postToc(this.props.doc, this.props.anchorPrefix);
                if (entries.length === 0) return null;
                return this.props.renderToc({ key, entries, title: block.attrs?.title?.trim() || undefined });
            }
            default:
                return null;
        }
    }
}

function headingText(content: readonly PostInline[] | undefined): string {
    return (content ?? [])
        .map((node) => (node.type === "text" ? node.text : " "))
        .join("")
        .replace(/\s+/g, " ")
        .trim();
}

/** Where {@link PostBodyProps.intro} goes: after the lede, else before the first heading, else first. */
function introSlot(renderer: Renderer<unknown>): number {
    if (renderer.lede !== -1) return renderer.lede + 1;
    if (renderer.firstHeading !== -1) return renderer.firstHeading;
    return 0;
}

/** The post body: one `<div>` holding every top-level block in order (and the intro, when given). */
export function PostBody<P>(props: PostBodyProps<P>): ReactNode {
    const renderer = new Renderer(props);
    const blocks = Array.isArray(props.doc?.content) ? props.doc.content : [];
    const children = blocks.map((block, position) => renderer.block(block, position));
    if (props.intro) {
        children.splice(introSlot(renderer as Renderer<unknown>), 0, h(Fragment, { key: "intro" }, props.intro));
    }
    return h("div", { className: props.classes.root }, ...children);
}
