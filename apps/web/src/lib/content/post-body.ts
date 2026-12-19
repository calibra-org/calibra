import {
    codeLanguageName,
    embedPageUrl,
    embedSrc,
    POST_DEFAULTS,
    postCollectionIds,
    postHeadings,
    postProductIds,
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

/** The ids the page loader reads for {@link PostProducts}: cards and manual grids, and collection grids with their largest limit. */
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
        productIds: postProductIds(doc),
        collections: postCollectionIds(doc).flatMap((id) => (limits.has(id) ? [{ id, limit: limits.get(id)! }] : [])),
    };
}

export interface PostBodyClasses {
    root?: string;
    p?: string;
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
    /** The horizontally scrollable region around a table. */
    tableWrap?: string;
    table?: string;
    th?: string;
    td?: string;
    link?: string;
    strong?: string;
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
    renderProductCard(props: { product: P; layout: ProductCardLayout; note?: string; key: string }): ReactNode;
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
     * Whether a picture near the top may load with priority. `false` when a cover above the body is
     * already the page's priority image, so the two never compete.
     */
    eagerImage: boolean;
}

/** How many top-level blocks count as "near the top" for an eager first image. */
const EAGER_IMAGE_BLOCKS = 3;

const h = createElement;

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
    private readonly props: PostBodyProps<P>;

    constructor(props: PostBodyProps<P>) {
        this.props = props;
        this.anchors = new Map(postHeadings(props.doc).map((entry) => [entry.block, `${props.anchorPrefix}h-${entry.index}`]));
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
        if (has("code")) node = h("code", { className: classes.code, dir: "ltr" }, node);
        if (has("strike")) node = h("s", null, node);
        if (has("underline")) node = h("u", null, node);
        if (has("italic")) node = h("em", null, node);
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

    private flowBlock(block: PostFlowBlock, key: string): ReactNode {
        const { classes } = this.props;
        switch (block.type) {
            case "paragraph":
                if (!hasText(block.content)) return null;
                return h(
                    "p",
                    { key, className: join(classes.p, alignClass(block.attrs?.textAlign, classes)) },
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
        return (rows ?? []).map((row, rowIndex) =>
            h(
                "tr",
                { key: `${key}.${rowIndex}` },
                ...(row.content ?? []).map((cell, cellIndex) => {
                    const cellKey = `${key}.${rowIndex}.${cellIndex}`;
                    const header = cell.type === "tableHeader";
                    return h(
                        header ? "th" : "td",
                        {
                            key: cellKey,
                            className: header ? classes.th : classes.td,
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
                return h(
                    `h${level}`,
                    { key, id, className: join(classes[`h${level}`], alignClass(block.attrs?.textAlign, classes)) },
                    ...this.inline(block.content, key),
                    anchor,
                );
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
            case "table":
                return h(
                    "div",
                    { key, role: "region", "aria-label": this.props.tableLabel, tabIndex: 0, className: classes.tableWrap },
                    h("table", { className: classes.table }, h("tbody", null, ...this.rows(block.content, key))),
                );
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
                    note: block.attrs.note || undefined,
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

/** The post body: one `<div>` holding every top-level block in order. */
export function PostBody<P>(props: PostBodyProps<P>): ReactNode {
    const renderer = new Renderer(props);
    const blocks = Array.isArray(props.doc?.content) ? props.doc.content : [];
    return h("div", { className: props.classes.root }, ...blocks.map((block, position) => renderer.block(block, position)));
}
