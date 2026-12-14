import type { LinkValue } from "@raayti/links";

/**
 * The blog post body (`PostDocument`): a restricted, ProseMirror-shaped JSON tree
 * (`{type, attrs?, content?, marks?, text?}`) that the admin editor emits with `getJSON()` and the
 * API validates with {@link checkPostDocument}. It is never HTML: media is a `media_id`, products and
 * collections are ids (live price and stock are read when the page renders), links are structured
 * {@link LinkValue}s. Heading anchors are derived (`h-{index}`), never stored.
 *
 * Attribute names are the stored names (`media_id`, `product_ids`, …). Optional attributes are
 * omitted when they hold their default; the normalizer fills enum defaults that are missing and drops
 * attributes it does not know.
 */

/** Every node type a v1 document may hold. */
export const POST_NODES = [
    "doc",
    "paragraph",
    "heading",
    "bulletList",
    "orderedList",
    "listItem",
    "blockquote",
    "horizontalRule",
    "codeBlock",
    "table",
    "tableRow",
    "tableHeader",
    "tableCell",
    "image",
    "callout",
    "embed",
    "gallery",
    "productCard",
    "productGrid",
    "button",
    "tocMarker",
    "text",
    "hardBreak",
] as const;
export type PostNodeType = (typeof POST_NODES)[number];

/** Node types kept for a later version (collapsible details, footnotes): refused in v1. */
export const RESERVED_POST_NODES = ["details", "detailsSummary", "detailsContent", "footnoteRef", "footnotes"] as const;

/** Every mark a text node may carry, in their canonical order. */
export const POST_MARKS = ["bold", "italic", "underline", "strike", "code", "link"] as const;
export type PostMarkType = (typeof POST_MARKS)[number];

/** Nodes that may sit directly in the document. */
export const TOP_LEVEL_BLOCKS = [
    "paragraph",
    "heading",
    "bulletList",
    "orderedList",
    "blockquote",
    "horizontalRule",
    "codeBlock",
    "table",
    "image",
    "callout",
    "embed",
    "gallery",
    "productCard",
    "productGrid",
    "button",
    "tocMarker",
] as const;
export type PostBlockType = (typeof TOP_LEVEL_BLOCKS)[number];

/** Blocks a list item (after its first paragraph), a callout and a table cell may hold. */
export const FLOW_BLOCKS = ["paragraph", "bulletList", "orderedList"] as const;

/**
 * What each container may hold. `listItem` additionally starts with a paragraph; `paragraph`,
 * `heading` hold inline nodes; `codeBlock` holds unmarked text only.
 */
export const POST_CHILDREN = {
    doc: TOP_LEVEL_BLOCKS,
    bulletList: ["listItem"],
    orderedList: ["listItem"],
    listItem: FLOW_BLOCKS,
    blockquote: ["paragraph"],
    callout: FLOW_BLOCKS,
    table: ["tableRow"],
    tableRow: ["tableHeader", "tableCell"],
    tableHeader: FLOW_BLOCKS,
    tableCell: FLOW_BLOCKS,
    paragraph: ["text", "hardBreak"],
    heading: ["text", "hardBreak"],
    codeBlock: ["text"],
} as const satisfies Partial<Record<PostNodeType, readonly PostNodeType[]>>;

/** Whether `value` is one of `values` (an attr enum): the one membership test the validator and the editor share. */
export function isOneOf<T extends string | number>(values: readonly T[], value: unknown): value is T {
    return (values as readonly unknown[]).includes(value);
}

/** `value` when it is one of `values`, else `fallback` (the lenient read of a copied or missing enum attr). */
export function oneOf<T extends string | number>(values: readonly T[], value: unknown, fallback: T): T {
    return isOneOf(values, value) ? value : fallback;
}

/** Block alignment besides the default `start` (logical, so it follows the text direction). */
export const TEXT_ALIGNS = ["center", "end"] as const;
export type PostTextAlign = (typeof TEXT_ALIGNS)[number];

export const HEADING_LEVELS = [2, 3, 4] as const;
export type PostHeadingLevel = (typeof HEADING_LEVELS)[number];

export const CALLOUT_TONES = ["info", "tip", "warning", "danger"] as const;
export type CalloutTone = (typeof CALLOUT_TONES)[number];

/** Image widths: about a third, two thirds, or the whole column (the product description's set). */
export const IMAGE_SIZES = ["small", "medium", "full"] as const;
export type PostImageSize = (typeof IMAGE_SIZES)[number];

export const IMAGE_ALIGNS = ["start", "center", "end"] as const;
export type PostImageAlign = (typeof IMAGE_ALIGNS)[number];

export const GALLERY_LAYOUTS = ["grid", "carousel"] as const;
export type GalleryLayout = (typeof GALLERY_LAYOUTS)[number];

export const GALLERY_COLUMNS = [2, 3] as const;
export type GalleryColumns = (typeof GALLERY_COLUMNS)[number];

export const EMBED_PROVIDERS = ["aparat", "youtube"] as const;
export type EmbedProvider = (typeof EMBED_PROVIDERS)[number];

export const BUTTON_VARIANTS = ["primary", "secondary"] as const;
export type ButtonVariant = (typeof BUTTON_VARIANTS)[number];

export const BUTTON_ALIGNS = ["start", "center", "end"] as const;
export type ButtonAlign = (typeof BUTTON_ALIGNS)[number];

export const PRODUCT_CARD_LAYOUTS = ["horizontal", "compact"] as const;
export type ProductCardLayout = (typeof PRODUCT_CARD_LAYOUTS)[number];

export const PRODUCT_GRID_SOURCES = ["manual", "collection"] as const;
export type ProductGridSource = (typeof PRODUCT_GRID_SOURCES)[number];

export const PRODUCT_GRID_COLUMNS = [2, 3, 4] as const;
export type ProductGridColumns = (typeof PRODUCT_GRID_COLUMNS)[number];

/**
 * Code block languages. Only a label today: neither the admin nor the storefront highlights code
 * (highlighting is a later decision; see the web blog reference).
 */
export const CODE_LANGUAGES = [
    "plaintext",
    "bash",
    "css",
    "html",
    "javascript",
    "json",
    "markdown",
    "php",
    "python",
    "sql",
    "typescript",
    "yaml",
] as const;
export type CodeLanguage = (typeof CODE_LANGUAGES)[number];

const CODE_LANGUAGE_NAMES: Record<Exclude<CodeLanguage, "plaintext">, string> = {
    bash: "Bash",
    css: "CSS",
    html: "HTML",
    javascript: "JavaScript",
    json: "JSON",
    markdown: "Markdown",
    php: "PHP",
    python: "Python",
    sql: "SQL",
    typescript: "TypeScript",
    yaml: "YAML",
};

/**
 * A code block language's label as programmers write it (technical terms stay English in Persian
 * copy), `null` for plain text and anything outside {@link CODE_LANGUAGES}: shown on the block's
 * header in the editor and on the storefront.
 */
export function codeLanguageName(language: unknown): string | null {
    return isOneOf(CODE_LANGUAGES, language) && language !== "plaintext" ? CODE_LANGUAGE_NAMES[language] : null;
}

/** Defaults the normalizer fills when an enum attribute is missing; filled values are stored. */
export const POST_DEFAULTS = {
    imageSize: "full",
    imageAlign: "center",
    calloutTone: "info",
    galleryLayout: "grid",
    galleryColumns: 3,
    productCardLayout: "horizontal",
    productGridColumns: 3,
    productGridLimit: 4,
    buttonVariant: "primary",
    buttonAlign: "start",
} as const;

/** Document caps. The API measures the byte cap on the canonical JSON of the normalized document. */
export const POST_DOC_MAX_BYTES = 400_000;
/** Top-level blocks. */
export const POST_MAX_BLOCKS = 600;
/** Characters of text (code points, code blocks included). */
export const POST_MAX_TEXT_CHARS = 80_000;
/** Product references (cards plus hand-picked grid products, counted per occurrence). */
export const POST_MAX_PRODUCT_REFS = 60;
/** Media references (images plus gallery items, counted per occurrence). */
export const POST_MAX_MEDIA_REFS = 150;
export const POST_MAX_EMBEDS = 20;
export const POST_GALLERY_MIN_ITEMS = 2;
export const POST_MAX_GALLERY_ITEMS = 24;
export const POST_GRID_MIN = 2;
export const POST_GRID_MAX = 8;
export const POST_TABLE_MAX_COLS = 20;
export const POST_TABLE_MAX_ROWS = 200;
export const POST_CELL_MAX_SPAN = 50;
/** How deep lists may nest (a top-level list is depth 1). */
export const POST_LIST_MAX_DEPTH = 4;
export const POST_CALLOUT_MAX_CHILDREN = 20;
export const POST_CODE_MAX_CHARS = 10_000;
export const POST_ORDERED_START_MAX = 9999;
export const POST_MAX_TOC_MARKERS = 1;

/** The longest value of each text attribute, in characters. */
export const POST_TEXT_CAPS = {
    alt: 200,
    caption: 300,
    cite: 120,
    calloutTitle: 80,
    productNote: 160,
    gridTitle: 80,
    buttonLabel: 60,
    tocTitle: 60,
} as const;

/** Reading speed in words per minute per locale (the estimate never goes below one minute). */
export const READING_WPM = { fa: 200, en: 230 } as const;

export type PostMark =
    | { type: "bold" | "italic" | "underline" | "strike" | "code" }
    | { type: "link"; attrs: { link: LinkValue } };

export interface PostText {
    type: "text";
    text: string;
    marks?: PostMark[];
}

export interface PostHardBreak {
    type: "hardBreak";
}

export type PostInline = PostText | PostHardBreak;

export interface PostParagraph {
    type: "paragraph";
    attrs?: { textAlign?: PostTextAlign };
    content?: PostInline[];
}

export interface PostHeading {
    type: "heading";
    attrs: { level: PostHeadingLevel; textAlign?: PostTextAlign };
    content?: PostInline[];
}

export type PostFlowBlock = PostParagraph | PostBulletList | PostOrderedList;

export interface PostListItem {
    type: "listItem";
    /** A paragraph first, then paragraphs and nested lists. */
    content: PostFlowBlock[];
}

export interface PostBulletList {
    type: "bulletList";
    content: PostListItem[];
}

export interface PostOrderedList {
    type: "orderedList";
    /** `start` is omitted when it is 1. */
    attrs?: { start?: number };
    content: PostListItem[];
}

export interface PostBlockquote {
    type: "blockquote";
    attrs?: { cite?: string };
    content: PostParagraph[];
}

export interface PostHorizontalRule {
    type: "horizontalRule";
}

export interface PostCodeBlock {
    type: "codeBlock";
    attrs?: { language?: CodeLanguage };
    content?: PostText[];
}

export interface PostTableCell {
    type: "tableCell" | "tableHeader";
    /** Spans are omitted when they are 1. */
    attrs?: { colspan?: number; rowspan?: number };
    content: PostFlowBlock[];
}

export interface PostTableRow {
    type: "tableRow";
    content: PostTableCell[];
}

export interface PostTable {
    type: "table";
    content: PostTableRow[];
}

export interface PostImage {
    type: "image";
    attrs: { media_id: number; alt: string; caption?: string; size: PostImageSize; align: PostImageAlign };
}

export interface PostCallout {
    type: "callout";
    attrs: { tone: CalloutTone; title?: string };
    content: PostFlowBlock[];
}

export interface PostEmbed {
    type: "embed";
    /** `start` (seconds) is YouTube only and omitted when it is 0. */
    attrs: { provider: EmbedProvider; id: string; caption?: string; start?: number };
}

export interface PostGalleryItem {
    media_id: number;
    alt: string;
    caption?: string;
}

export interface PostGallery {
    type: "gallery";
    /** `columns` is stored for the grid layout only. */
    attrs: { items: PostGalleryItem[]; layout: GalleryLayout; columns?: GalleryColumns };
}

export interface PostProductCard {
    type: "productCard";
    attrs: { product_id: number; layout: ProductCardLayout; note?: string };
}

export interface PostProductGrid {
    type: "productGrid";
    /**
     * `manual`: `product_ids` (2–8, in order). `collection`: `collection_id` and `limit` (2–8). The
     * other source's attributes are dropped.
     */
    attrs: {
        source: ProductGridSource;
        product_ids?: number[];
        collection_id?: number;
        limit?: number;
        columns: ProductGridColumns;
        title?: string;
    };
}

export interface PostButton {
    type: "button";
    /** A button without a label or a link is kept in the draft and renders nothing. */
    attrs: { label: string; link?: LinkValue; variant: ButtonVariant; align: ButtonAlign };
}

export interface PostTocMarker {
    type: "tocMarker";
    attrs?: { title?: string };
}

/** A node that may sit directly in the document. */
export type PostBlock =
    | PostParagraph
    | PostHeading
    | PostBulletList
    | PostOrderedList
    | PostBlockquote
    | PostHorizontalRule
    | PostCodeBlock
    | PostTable
    | PostImage
    | PostCallout
    | PostEmbed
    | PostGallery
    | PostProductCard
    | PostProductGrid
    | PostButton
    | PostTocMarker;

/** Any node of a post document. */
export type PostNode = PostBlock | PostListItem | PostTableRow | PostTableCell | PostInline;

export interface PostDocument {
    type: "doc";
    content: PostBlock[];
}

/** The smallest valid document: one empty paragraph. */
export function emptyPostDocument(): PostDocument {
    return { type: "doc", content: [{ type: "paragraph" }] };
}
