import { type LinkValue, readLink } from "@raayti/links";

import { canonicalJson, utf8Length } from "../core/ids";
import { checkPlainText, checkRichRun } from "../core/text";

import { isEmbedId } from "./embed";
import {
    BUTTON_ALIGNS,
    BUTTON_VARIANTS,
    CALLOUT_TONES,
    CODE_LANGUAGES,
    EMBED_PROVIDERS,
    emptyPostDocument,
    FLOW_BLOCKS,
    GALLERY_COLUMNS,
    GALLERY_LAYOUTS,
    HEADING_LEVELS,
    IMAGE_ALIGNS,
    IMAGE_SIZES,
    POST_CALLOUT_MAX_CHILDREN,
    POST_CELL_MAX_SPAN,
    POST_CODE_MAX_CHARS,
    POST_DEFAULTS,
    POST_DOC_MAX_BYTES,
    POST_GALLERY_MIN_ITEMS,
    POST_GRID_MAX,
    POST_GRID_MIN,
    POST_LIST_MAX_DEPTH,
    POST_MARKS,
    POST_MAX_BLOCKS,
    POST_MAX_EMBEDS,
    POST_MAX_GALLERY_ITEMS,
    POST_MAX_MEDIA_REFS,
    POST_MAX_PRODUCT_REFS,
    POST_MAX_TEXT_CHARS,
    POST_MAX_TOC_MARKERS,
    POST_NODES,
    POST_ORDERED_START_MAX,
    POST_TABLE_MAX_COLS,
    POST_TABLE_MAX_ROWS,
    POST_TEXT_CAPS,
    PRODUCT_CARD_LAYOUTS,
    PRODUCT_GRID_COLUMNS,
    PRODUCT_GRID_SOURCES,
    TEXT_ALIGNS,
    TOP_LEVEL_BLOCKS,
    type PostBlock,
    type PostDocument,
    type PostFlowBlock,
    type PostHeadingLevel,
    type PostGalleryItem,
    type PostInline,
    type PostListItem,
    type PostMark,
    type PostParagraph,
    type PostTableCell,
    type PostTableRow,
    type PostText,
} from "./model";

/** Every problem {@link checkPostDocument} reports. Each one rejects a write. */
export type PostIssueCode =
    /** Not a document, or a node that is not an object with a `type`. */
    | "E_POST_INVALID"
    /** A node type outside the v1 allowlist (the reserved v1.1 types included). */
    | "E_POST_NODE_UNKNOWN"
    /** A known node where its parent may not hold it. */
    | "E_POST_NODE_MISPLACED"
    /** A container with no children, or a list item that does not start with a paragraph. */
    | "E_POST_CONTENT_INVALID"
    | "E_POST_MARK_UNKNOWN"
    /** A mark where marks are not allowed (code blocks). */
    | "E_POST_MARK_INVALID"
    /** An attribute with a value outside its enum, range or type. */
    | "E_POST_ATTR_INVALID"
    | "E_POST_TEXT_HTML"
    | "E_POST_TEXT_CONTROL"
    | "E_POST_TEXT_TOO_LONG"
    | "E_POST_LINK_INVALID"
    | "E_POST_EMBED_INVALID"
    | "E_POST_LIMIT_BLOCKS"
    | "E_POST_LIMIT_TEXT"
    | "E_POST_LIMIT_BYTES"
    | "E_POST_LIMIT_PRODUCTS"
    | "E_POST_LIMIT_MEDIA"
    | "E_POST_LIMIT_EMBEDS"
    | "E_POST_LIMIT_TABLE"
    | "E_POST_LIMIT_DEPTH"
    | "E_POST_LIMIT_CODE"
    | "E_POST_TOC_DUPLICATE";

export interface PostIssue {
    code: PostIssueCode;
    /** A dotted JSON path into the submitted document (`content.3.attrs.media_id`); `""` is the root. */
    path: string;
    params?: Record<string, string | number>;
}

/** What checking a document needs from its caller. */
export interface PostCheckContext {
    /**
     * Reads one link value (and may record it for the caller's tenant checks); `null` when it is not
     * usable, which the checker reports as `E_POST_LINK_INVALID`. Defaults to `readLink`.
     */
    link?(raw: unknown, path: string): LinkValue | null;
}

export interface PostCheckResult {
    /** The normalized document (best effort when there are issues: refused nodes are dropped). */
    doc: PostDocument;
    issues: PostIssue[];
}

type Raw = Record<string, unknown>;

function isRecord(value: unknown): value is Raw {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function join(path: string, ...keys: (string | number)[]): string {
    return [path, ...keys].filter((part) => part !== "").join(".");
}

function isPositiveId(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isWholeNumber(value: unknown, min: number, max: number): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

const TEXT_CODES = {
    text_html: "E_POST_TEXT_HTML",
    text_control_chars: "E_POST_TEXT_CONTROL",
    text_too_long: "E_POST_TEXT_TOO_LONG",
} as const;

/** Bidi embedding / override / isolate controls, refused in code too. */
const BIDI_OVERRIDE = new RegExp("[‪-‮⁦-⁩]");
/** C0 / C1 controls except tab and newline. */
// oxlint-disable-next-line no-control-regex -- matching control characters is the point: they are refused in code blocks
const CODE_CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/;

/** The longest YouTube start offset, in seconds (99:59:59). */
const EMBED_START_MAX = 359_999;

/**
 * Checks a submitted post body and returns its canonical form plus every problem found.
 *
 * Normalizes: unknown attributes are dropped, `null` attributes read as absent, missing enum
 * attributes take their default ({@link POST_DEFAULTS}), defaults that carry no information
 * (`textAlign: "start"`, `start: 1`, spans of 1) are omitted, empty text nodes drop, neighbouring text
 * with the same marks merges, marks come in canonical order, and trailing empty paragraphs are
 * trimmed (one stays when the document would otherwise be empty).
 *
 * Validates: the node and mark allowlist, what each container may hold, attribute enums and ranges,
 * text (no markup-looking text, control or bidi-override characters; code blocks may hold markup and
 * newlines, which render as text), links through `context.link`, embed ids through the provider
 * patterns, and the document caps. Running it on its own output changes nothing.
 *
 * Tenant checks (the media, products, collections and link targets exist in the shop) are the API's.
 */
export function checkPostDocument(raw: unknown, context: PostCheckContext = {}): PostCheckResult {
    const issues: PostIssue[] = [];
    const counts = { text: 0, products: 0, media: 0, embeds: 0, toc: 0 };
    const readOneLink = context.link ?? ((value: unknown) => readLink(value));

    const report = (code: PostIssueCode, path: string, params?: PostIssue["params"]) => {
        issues.push(params ? { code, path, params } : { code, path });
    };

    const enumAttr = <T extends string | number>(attrs: Raw, key: string, values: readonly T[], fallback: T, path: string): T => {
        const value = attrs[key];
        if (value === undefined || value === null) return fallback;
        if ((values as readonly unknown[]).includes(value)) return value as T;
        report("E_POST_ATTR_INVALID", join(path, "attrs", key));
        return fallback;
    };

    const optionalEnum = <T extends string | number>(
        attrs: Raw,
        key: string,
        values: readonly T[],
        path: string,
    ): T | undefined => {
        const value = attrs[key];
        if (value === undefined || value === null) return undefined;
        if ((values as readonly unknown[]).includes(value)) return value as T;
        report("E_POST_ATTR_INVALID", join(path, "attrs", key));
        return undefined;
    };

    /** A single-line text attribute: trimmed, `""` when absent. */
    const textAttr = (value: unknown, maxLength: number, path: string): string => {
        if (value === undefined || value === null) return "";
        if (typeof value !== "string") {
            report("E_POST_ATTR_INVALID", path);
            return "";
        }
        const result = checkPlainText(value, { maxLength });
        if (!result.ok) {
            report(TEXT_CODES[result.code], path, result.params);
            return "";
        }
        return result.value;
    };

    const textAlign = (attrs: Raw, path: string): (typeof TEXT_ALIGNS)[number] | undefined => {
        if (attrs.textAlign === "start") return undefined;
        return optionalEnum(attrs, "textAlign", TEXT_ALIGNS, path);
    };

    const countMedia = (path: string) => {
        counts.media += 1;
        if (counts.media === POST_MAX_MEDIA_REFS + 1) report("E_POST_LIMIT_MEDIA", path, { max: POST_MAX_MEDIA_REFS });
    };

    const countProducts = (amount: number, path: string) => {
        const before = counts.products;
        counts.products += amount;
        if (before <= POST_MAX_PRODUCT_REFS && counts.products > POST_MAX_PRODUCT_REFS) {
            report("E_POST_LIMIT_PRODUCTS", path, { max: POST_MAX_PRODUCT_REFS });
        }
    };

    const readMarks = (rawMarks: unknown, path: string): PostMark[] | null => {
        if (rawMarks === undefined || rawMarks === null) return [];
        if (!Array.isArray(rawMarks)) {
            report("E_POST_INVALID", path);
            return null;
        }
        const found = new Map<string, PostMark>();
        let ok = true;
        rawMarks.forEach((mark, index) => {
            const at = join(path, index);
            if (!isRecord(mark) || typeof mark.type !== "string") {
                report("E_POST_INVALID", at);
                ok = false;
                return;
            }
            if (!(POST_MARKS as readonly string[]).includes(mark.type)) {
                report("E_POST_MARK_UNKNOWN", at, { type: mark.type });
                ok = false;
                return;
            }
            if (mark.type === "link") {
                const attrs = isRecord(mark.attrs) ? mark.attrs : {};
                const link = readOneLink(attrs.link, join(at, "attrs", "link"));
                if (link === null) {
                    report("E_POST_LINK_INVALID", join(at, "attrs", "link"));
                    ok = false;
                    return;
                }
                found.set("link", { type: "link", attrs: { link } });
                return;
            }
            found.set(mark.type, { type: mark.type as Exclude<PostMark["type"], "link"> });
        });
        if (!ok) return null;
        return POST_MARKS.flatMap((type) => {
            const mark = found.get(type);
            return mark ? [mark] : [];
        });
    };

    /** Inline content of a paragraph or heading (text with marks, hard breaks). */
    const checkInline = (rawContent: unknown, path: string): PostInline[] => {
        if (rawContent === undefined || rawContent === null) return [];
        if (!Array.isArray(rawContent)) {
            report("E_POST_INVALID", join(path, "content"));
            return [];
        }
        const out: PostInline[] = [];
        rawContent.forEach((node, index) => {
            const at = join(path, "content", index);
            if (!isRecord(node) || typeof node.type !== "string") {
                report("E_POST_INVALID", at);
                return;
            }
            if (node.type === "hardBreak") {
                out.push({ type: "hardBreak" });
                return;
            }
            if (node.type !== "text") {
                reportUnplaced(node.type, at);
                return;
            }
            if (typeof node.text !== "string") {
                report("E_POST_INVALID", join(at, "text"));
                return;
            }
            const text = checkRichRun(node.text);
            if (!text.ok) {
                report(TEXT_CODES[text.code], join(at, "text"));
                return;
            }
            const marks = readMarks(node.marks, join(at, "marks"));
            if (marks === null || text.value === "") return;
            counts.text += text.length;
            const next: PostText =
                marks.length > 0 ? { type: "text", text: text.value, marks } : { type: "text", text: text.value };
            const last = out[out.length - 1];
            if (last?.type === "text" && canonicalJson(last.marks ?? []) === canonicalJson(next.marks ?? [])) {
                out[out.length - 1] = { ...last, text: last.text + next.text };
            } else {
                out.push(next);
            }
        });
        return out;
    };

    /** The unmarked text of a code block (newlines and markup kept: it renders as text). */
    const checkCode = (rawContent: unknown, path: string): PostText[] => {
        if (rawContent === undefined || rawContent === null) return [];
        if (!Array.isArray(rawContent)) {
            report("E_POST_INVALID", join(path, "content"));
            return [];
        }
        let code = "";
        rawContent.forEach((node, index) => {
            const at = join(path, "content", index);
            if (!isRecord(node) || node.type !== "text" || typeof node.text !== "string") {
                if (isRecord(node) && typeof node.type === "string" && node.type !== "text") reportUnplaced(node.type, at);
                else report("E_POST_INVALID", at);
                return;
            }
            if (Array.isArray(node.marks) && node.marks.length > 0) {
                report("E_POST_MARK_INVALID", join(at, "marks"));
                return;
            }
            const value = node.text.replace(/\r\n?/g, "\n");
            if (BIDI_OVERRIDE.test(value) || CODE_CONTROL.test(value)) {
                report("E_POST_TEXT_CONTROL", join(at, "text"));
                return;
            }
            code += value;
        });
        const length = [...code].length;
        if (length > POST_CODE_MAX_CHARS) {
            report("E_POST_LIMIT_CODE", path, { max: POST_CODE_MAX_CHARS });
            return [];
        }
        counts.text += length;
        return code === "" ? [] : [{ type: "text", text: code }];
    };

    function reportUnplaced(type: string, path: string) {
        if ((POST_NODES as readonly string[]).includes(type)) report("E_POST_NODE_MISPLACED", path, { type });
        else report("E_POST_NODE_UNKNOWN", path, { type });
    }

    /** The children of a container; reports an empty or non-array content. */
    const checkChildren = <T>(
        rawContent: unknown,
        path: string,
        allowed: readonly string[],
        read: (node: Raw, at: string) => T | null,
    ): T[] => {
        if (!Array.isArray(rawContent) || rawContent.length === 0) {
            report("E_POST_CONTENT_INVALID", join(path, "content"));
            return [];
        }
        const out: T[] = [];
        rawContent.forEach((node, index) => {
            const at = join(path, "content", index);
            if (!isRecord(node) || typeof node.type !== "string") {
                report("E_POST_INVALID", at);
                return;
            }
            if (!allowed.includes(node.type)) {
                reportUnplaced(node.type, at);
                return;
            }
            const checked = read(node, at);
            if (checked !== null) out.push(checked);
        });
        return out;
    };

    const checkParagraph = (node: Raw, path: string): PostParagraph => {
        const attrs = isRecord(node.attrs) ? node.attrs : {};
        const align = textAlign(attrs, path);
        const content = checkInline(node.content, path);
        const out: PostParagraph = { type: "paragraph" };
        if (align) out.attrs = { textAlign: align };
        if (content.length > 0) out.content = content;
        return out;
    };

    const checkList = (node: Raw, path: string, depth: number): PostFlowBlock | null => {
        if (depth > POST_LIST_MAX_DEPTH) {
            report("E_POST_LIMIT_DEPTH", path, { max: POST_LIST_MAX_DEPTH });
            return null;
        }
        const items = checkChildren(node.content, path, ["listItem"], (item, at): PostListItem | null => {
            const children = checkChildren(item.content, at, FLOW_BLOCKS, (child, childAt) => checkFlow(child, childAt, depth));
            if (children.length === 0) return null;
            if (children[0]!.type !== "paragraph") {
                report("E_POST_CONTENT_INVALID", join(at, "content", 0));
                return null;
            }
            return { type: "listItem", content: children };
        });
        if (node.type === "bulletList") return { type: "bulletList", content: items };
        const attrs = isRecord(node.attrs) ? node.attrs : {};
        const start = attrs.start;
        if (start === undefined || start === null || start === 1) return { type: "orderedList", content: items };
        if (!isWholeNumber(start, 1, POST_ORDERED_START_MAX)) {
            report("E_POST_ATTR_INVALID", join(path, "attrs", "start"), { max: POST_ORDERED_START_MAX });
            return { type: "orderedList", content: items };
        }
        return { type: "orderedList", attrs: { start }, content: items };
    };

    /** A block inside a list item, callout or table cell; `depth` is the enclosing list depth. */
    function checkFlow(node: Raw, path: string, depth: number): PostFlowBlock | null {
        if (node.type === "paragraph") return checkParagraph(node, path);
        return checkList(node, path, depth + 1);
    }

    const checkTable = (node: Raw, path: string): PostBlock | null => {
        if (Array.isArray(node.content) && node.content.length > POST_TABLE_MAX_ROWS) {
            report("E_POST_LIMIT_TABLE", join(path, "content"), { max_rows: POST_TABLE_MAX_ROWS });
            return null;
        }
        const rows = checkChildren(node.content, path, ["tableRow"], (row, rowPath): PostTableRow | null => {
            let columns = 0;
            const cells = checkChildren(row.content, rowPath, ["tableHeader", "tableCell"], (cell, cellPath): PostTableCell => {
                const attrs = isRecord(cell.attrs) ? cell.attrs : {};
                const spans: PostTableCell["attrs"] = {};
                for (const key of ["colspan", "rowspan"] as const) {
                    const value = attrs[key];
                    if (value === undefined || value === null || value === 1) continue;
                    if (isWholeNumber(value, 1, POST_CELL_MAX_SPAN)) spans[key] = value;
                    else report("E_POST_ATTR_INVALID", join(cellPath, "attrs", key), { max: POST_CELL_MAX_SPAN });
                }
                columns += spans.colspan ?? 1;
                const content = checkChildren(cell.content, cellPath, FLOW_BLOCKS, (child, at) => checkFlow(child, at, 0));
                const out: PostTableCell = { type: cell.type as PostTableCell["type"], content };
                if (spans.colspan || spans.rowspan) out.attrs = spans;
                return out;
            });
            if (columns > POST_TABLE_MAX_COLS) {
                report("E_POST_LIMIT_TABLE", rowPath, { max_cols: POST_TABLE_MAX_COLS });
                return null;
            }
            return { type: "tableRow", content: cells };
        });
        return { type: "table", content: rows };
    };

    const checkGalleryItems = (value: unknown, path: string): PostGalleryItem[] => {
        if (!Array.isArray(value) || value.length < POST_GALLERY_MIN_ITEMS || value.length > POST_MAX_GALLERY_ITEMS) {
            report("E_POST_ATTR_INVALID", path, { min: POST_GALLERY_MIN_ITEMS, max: POST_MAX_GALLERY_ITEMS });
            return [];
        }
        const items: PostGalleryItem[] = [];
        value.forEach((item, index) => {
            const at = join(path, index);
            if (!isRecord(item) || !isPositiveId(item.media_id)) {
                report("E_POST_ATTR_INVALID", join(at, "media_id"));
                return;
            }
            countMedia(at);
            const out: PostGalleryItem = {
                media_id: item.media_id,
                alt: textAttr(item.alt, POST_TEXT_CAPS.alt, join(at, "alt")),
            };
            const caption = textAttr(item.caption, POST_TEXT_CAPS.caption, join(at, "caption"));
            if (caption) out.caption = caption;
            items.push(out);
        });
        return items;
    };

    const productIds = (value: unknown, path: string): number[] => {
        if (!Array.isArray(value) || value.length < POST_GRID_MIN || value.length > POST_GRID_MAX || !value.every(isPositiveId)) {
            report("E_POST_ATTR_INVALID", path, { min: POST_GRID_MIN, max: POST_GRID_MAX });
            return [];
        }
        return value as number[];
    };

    const checkTopBlock = (node: Raw, path: string): PostBlock | null => {
        const attrs = isRecord(node.attrs) ? node.attrs : {};
        switch (node.type as (typeof TOP_LEVEL_BLOCKS)[number]) {
            case "paragraph":
                return checkParagraph(node, path);
            case "heading": {
                const level = attrs.level;
                if (!(HEADING_LEVELS as readonly unknown[]).includes(level)) {
                    report("E_POST_ATTR_INVALID", join(path, "attrs", "level"));
                    return null;
                }
                const align = textAlign(attrs, path);
                const content = checkInline(node.content, path);
                return {
                    type: "heading",
                    attrs: align ? { level: level as PostHeadingLevel, textAlign: align } : { level: level as PostHeadingLevel },
                    ...(content.length > 0 ? { content } : {}),
                };
            }
            case "bulletList":
            case "orderedList":
                return checkList(node, path, 1);
            case "blockquote": {
                const content = checkChildren(node.content, path, ["paragraph"], checkParagraph);
                const cite = textAttr(attrs.cite, POST_TEXT_CAPS.cite, join(path, "attrs", "cite"));
                return cite ? { type: "blockquote", attrs: { cite }, content } : { type: "blockquote", content };
            }
            case "horizontalRule":
                return { type: "horizontalRule" };
            case "codeBlock": {
                const language = optionalEnum(attrs, "language", CODE_LANGUAGES, path);
                const content = checkCode(node.content, path);
                return {
                    type: "codeBlock",
                    ...(language ? { attrs: { language } } : {}),
                    ...(content.length > 0 ? { content } : {}),
                };
            }
            case "table":
                return checkTable(node, path);
            case "image": {
                if (!isPositiveId(attrs.media_id)) {
                    report("E_POST_ATTR_INVALID", join(path, "attrs", "media_id"));
                    return null;
                }
                countMedia(path);
                const caption = textAttr(attrs.caption, POST_TEXT_CAPS.caption, join(path, "attrs", "caption"));
                return {
                    type: "image",
                    attrs: {
                        media_id: attrs.media_id,
                        alt: textAttr(attrs.alt, POST_TEXT_CAPS.alt, join(path, "attrs", "alt")),
                        ...(caption ? { caption } : {}),
                        size: enumAttr(attrs, "size", IMAGE_SIZES, POST_DEFAULTS.imageSize, path),
                        align: enumAttr(attrs, "align", IMAGE_ALIGNS, POST_DEFAULTS.imageAlign, path),
                    },
                };
            }
            case "callout": {
                if (Array.isArray(node.content) && node.content.length > POST_CALLOUT_MAX_CHILDREN) {
                    report("E_POST_CONTENT_INVALID", join(path, "content"), { max: POST_CALLOUT_MAX_CHILDREN });
                    return null;
                }
                const content = checkChildren(node.content, path, FLOW_BLOCKS, (child, at) => checkFlow(child, at, 0));
                const title = textAttr(attrs.title, POST_TEXT_CAPS.calloutTitle, join(path, "attrs", "title"));
                return {
                    type: "callout",
                    attrs: {
                        tone: enumAttr(attrs, "tone", CALLOUT_TONES, POST_DEFAULTS.calloutTone, path),
                        ...(title ? { title } : {}),
                    },
                    content,
                };
            }
            case "embed": {
                const provider = attrs.provider;
                if (!(EMBED_PROVIDERS as readonly unknown[]).includes(provider)) {
                    report("E_POST_EMBED_INVALID", join(path, "attrs", "provider"));
                    return null;
                }
                const embedProvider = provider as (typeof EMBED_PROVIDERS)[number];
                if (typeof attrs.id !== "string" || !isEmbedId(embedProvider, attrs.id)) {
                    report("E_POST_EMBED_INVALID", join(path, "attrs", "id"));
                    return null;
                }
                counts.embeds += 1;
                if (counts.embeds === POST_MAX_EMBEDS + 1) report("E_POST_LIMIT_EMBEDS", path, { max: POST_MAX_EMBEDS });
                const caption = textAttr(attrs.caption, POST_TEXT_CAPS.caption, join(path, "attrs", "caption"));
                let start: number | undefined;
                if (embedProvider === "youtube" && attrs.start !== undefined && attrs.start !== null && attrs.start !== 0) {
                    if (isWholeNumber(attrs.start, 0, EMBED_START_MAX)) start = attrs.start;
                    else report("E_POST_ATTR_INVALID", join(path, "attrs", "start"));
                }
                return {
                    type: "embed",
                    attrs: {
                        provider: embedProvider,
                        id: attrs.id,
                        ...(caption ? { caption } : {}),
                        ...(start ? { start } : {}),
                    },
                };
            }
            case "gallery": {
                const items = checkGalleryItems(attrs.items, join(path, "attrs", "items"));
                const layout = enumAttr(attrs, "layout", GALLERY_LAYOUTS, POST_DEFAULTS.galleryLayout, path);
                if (layout === "carousel") return { type: "gallery", attrs: { items, layout } };
                const columns = enumAttr(attrs, "columns", GALLERY_COLUMNS, POST_DEFAULTS.galleryColumns, path);
                return { type: "gallery", attrs: { items, layout, columns } };
            }
            case "productCard": {
                if (!isPositiveId(attrs.product_id)) {
                    report("E_POST_ATTR_INVALID", join(path, "attrs", "product_id"));
                    return null;
                }
                countProducts(1, path);
                const note = textAttr(attrs.note, POST_TEXT_CAPS.productNote, join(path, "attrs", "note"));
                return {
                    type: "productCard",
                    attrs: {
                        product_id: attrs.product_id,
                        layout: enumAttr(attrs, "layout", PRODUCT_CARD_LAYOUTS, POST_DEFAULTS.productCardLayout, path),
                        ...(note ? { note } : {}),
                    },
                };
            }
            case "productGrid": {
                const source = enumAttr(attrs, "source", PRODUCT_GRID_SOURCES, "manual", path);
                const columns = enumAttr(attrs, "columns", PRODUCT_GRID_COLUMNS, POST_DEFAULTS.productGridColumns, path);
                const title = textAttr(attrs.title, POST_TEXT_CAPS.gridTitle, join(path, "attrs", "title"));
                const extra = title ? { title } : {};
                if (source === "manual") {
                    const ids = productIds(attrs.product_ids, join(path, "attrs", "product_ids"));
                    countProducts(ids.length, path);
                    return { type: "productGrid", attrs: { source, product_ids: ids, columns, ...extra } };
                }
                if (!isPositiveId(attrs.collection_id)) {
                    report("E_POST_ATTR_INVALID", join(path, "attrs", "collection_id"));
                    return null;
                }
                let limit: number = POST_DEFAULTS.productGridLimit;
                if (attrs.limit !== undefined && attrs.limit !== null) {
                    if (isWholeNumber(attrs.limit, POST_GRID_MIN, POST_GRID_MAX)) limit = attrs.limit;
                    else report("E_POST_ATTR_INVALID", join(path, "attrs", "limit"), { min: POST_GRID_MIN, max: POST_GRID_MAX });
                }
                return { type: "productGrid", attrs: { source, collection_id: attrs.collection_id, limit, columns, ...extra } };
            }
            case "button": {
                let link: LinkValue | null = null;
                if (attrs.link !== undefined && attrs.link !== null) {
                    link = readOneLink(attrs.link, join(path, "attrs", "link"));
                    if (link === null) report("E_POST_LINK_INVALID", join(path, "attrs", "link"));
                }
                return {
                    type: "button",
                    attrs: {
                        label: textAttr(attrs.label, POST_TEXT_CAPS.buttonLabel, join(path, "attrs", "label")),
                        ...(link ? { link } : {}),
                        variant: enumAttr(attrs, "variant", BUTTON_VARIANTS, POST_DEFAULTS.buttonVariant, path),
                        align: enumAttr(attrs, "align", BUTTON_ALIGNS, POST_DEFAULTS.buttonAlign, path),
                    },
                };
            }
            case "tocMarker": {
                counts.toc += 1;
                if (counts.toc > POST_MAX_TOC_MARKERS) {
                    report("E_POST_TOC_DUPLICATE", path, { max: POST_MAX_TOC_MARKERS });
                    return null;
                }
                const title = textAttr(attrs.title, POST_TEXT_CAPS.tocTitle, join(path, "attrs", "title"));
                return title ? { type: "tocMarker", attrs: { title } } : { type: "tocMarker" };
            }
            default:
                return null;
        }
    };

    if (!isRecord(raw) || raw.type !== "doc" || !Array.isArray(raw.content)) {
        report("E_POST_INVALID", "");
        return { doc: emptyPostDocument(), issues };
    }
    if (raw.content.length > POST_MAX_BLOCKS) {
        report("E_POST_LIMIT_BLOCKS", "content", { max: POST_MAX_BLOCKS });
        return { doc: emptyPostDocument(), issues };
    }

    const blocks =
        raw.content.length === 0 ? [] : checkChildren(raw.content, "", TOP_LEVEL_BLOCKS, (node, at) => checkTopBlock(node, at));
    while (blocks.length > 0 && isEmptyParagraph(blocks[blocks.length - 1]!)) blocks.pop();
    const doc: PostDocument = blocks.length > 0 ? { type: "doc", content: blocks } : emptyPostDocument();

    if (counts.text > POST_MAX_TEXT_CHARS) report("E_POST_LIMIT_TEXT", "", { max: POST_MAX_TEXT_CHARS });
    if (utf8Length(canonicalJson(doc)) > POST_DOC_MAX_BYTES) report("E_POST_LIMIT_BYTES", "", { max: POST_DOC_MAX_BYTES });
    return { doc, issues };
}

function isEmptyParagraph(block: PostBlock): boolean {
    return block.type === "paragraph" && (block.content === undefined || block.content.length === 0);
}
