import {
    CODE_LANGUAGES,
    emptyPostDocument,
    POST_MARKS,
    POST_NODES,
    POST_TEXT_CAPS,
    type PostDocument,
} from "@raayti/composer/post";
import { readLink } from "@raayti/links";
import type { JSONContent } from "@tiptap/react";

import { readEmbedAttrs } from "./embed-attrs";
import {
    capText,
    galleryProblem,
    readGalleryColumns,
    readGalleryItems,
    readGalleryLayout,
    storedGalleryItems,
} from "./gallery-model";
import { linkFromAddress } from "./link";
import {
    productGridProblem,
    readCardLayout,
    readGridColumns,
    readGridLimit,
    readGridSource,
    readId,
    readProductIds,
} from "./product-grid-model";

type Raw = Record<string, unknown>;
type Out = { type: string; attrs?: Raw; content?: Out[]; marks?: Raw[]; text?: string };

const NODES = new Set<string>(POST_NODES);
const MARKS = new Set<string>(POST_MARKS);
/** Marks in the composer's canonical order (the editor's schema orders them its own way). */
const MARK_ORDER: readonly string[] = POST_MARKS;

function isPositiveId(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/**
 * A non-empty string attribute, or nothing (empty optional texts are omitted, like the server does).
 * These texts are single-line on the server, which refuses a line break, so a break typed into a
 * caption textarea becomes a space.
 */
function text(value: unknown): string | undefined {
    if (typeof value !== "string" || value.trim() === "") return undefined;
    return value.replace(/\s*[\r\n\u2028\u2029]+\s*/g, " ");
}

/** `attrs` without `null` / `undefined` values; `undefined` when nothing is left. */
function compact(attrs: Raw): Raw | undefined {
    const out: Raw = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (value !== null && value !== undefined) out[key] = value;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** A link mark keeps only its structured link; one with neither a link nor a storable `href` goes. */
function mark(raw: { type: string; attrs?: Raw }): Raw | null {
    if (!MARKS.has(raw.type)) return null;
    if (raw.type !== "link") return { type: raw.type };
    const attrs = raw.attrs ?? {};
    const link = readLink(attrs.link) ?? linkFromAddress(attrs.href as string | null | undefined);
    return link === null ? null : { type: "link", attrs: { link } };
}

/** The stored attributes of a node, per type (editor-only ones dropped, defaults that say nothing omitted). */
function attrsOf(type: string, attrs: Raw): Raw | undefined {
    switch (type) {
        case "paragraph":
            return compact({ textAlign: attrs.textAlign === "center" || attrs.textAlign === "end" ? attrs.textAlign : null });
        case "heading":
            return compact({
                level: attrs.level,
                textAlign: attrs.textAlign === "center" || attrs.textAlign === "end" ? attrs.textAlign : null,
            });
        case "orderedList":
            return compact({ start: typeof attrs.start === "number" && attrs.start !== 1 ? attrs.start : null });
        case "tableCell":
        case "tableHeader":
            return compact({
                colspan: typeof attrs.colspan === "number" && attrs.colspan > 1 ? attrs.colspan : null,
                rowspan: typeof attrs.rowspan === "number" && attrs.rowspan > 1 ? attrs.rowspan : null,
            });
        case "blockquote":
            return compact({ cite: text(attrs.cite) });
        case "codeBlock":
            /** StarterKit's ```` ```js ```` rule and a VS Code paste set any language name; only the post's are stored. */
            return compact({
                language: (CODE_LANGUAGES as readonly unknown[]).includes(attrs.language) ? attrs.language : null,
            });
        case "image": {
            /** Cut to the server's caps: a library alt text may be longer (512) than a post's (200). */
            const caption = text(attrs.caption);
            return compact({
                media_id: attrs.media_id,
                alt: capText(attrs.alt, POST_TEXT_CAPS.alt),
                caption: caption === undefined ? undefined : capText(caption, POST_TEXT_CAPS.caption),
                size: attrs.size,
                align: attrs.align,
            });
        }
        case "callout":
            return compact({ tone: attrs.tone, title: text(attrs.title) });
        case "button":
            return compact({
                label: typeof attrs.label === "string" ? attrs.label : "",
                link: readLink(attrs.link),
                variant: attrs.variant,
                align: attrs.align,
            });
        case "tocMarker":
            return compact({ title: text(attrs.title) });
        case "embed":
            return readEmbedAttrs(attrs) ?? undefined;
        case "gallery": {
            const layout = readGalleryLayout(attrs.layout);
            return compact({
                items: storedGalleryItems(readGalleryItems(attrs.items)),
                layout,
                columns: layout === "grid" ? readGalleryColumns(attrs.columns) : null,
            });
        }
        case "productCard":
            return compact({
                product_id: readId(attrs.product_id),
                layout: readCardLayout(attrs.layout),
                note: text(attrs.note),
            });
        case "productGrid": {
            const source = readGridSource(attrs.source);
            const columns = readGridColumns(attrs.columns);
            const title = text(attrs.title);
            if (source === "manual") return compact({ source, product_ids: readProductIds(attrs.product_ids), columns, title });
            return compact({
                source,
                collection_id: readId(attrs.collection_id),
                limit: readGridLimit(attrs.limit),
                columns,
                title,
            });
        }
        case "bulletList":
        case "listItem":
        case "table":
        case "tableRow":
        case "horizontalRule":
        case "hardBreak":
            return undefined;
        default:
            return compact(attrs);
    }
}

/**
 * Whether a shop block holds what the server needs: a valid video, at least two gallery pictures, a
 * product, a complete grid. One that does not yet stays in the editor (its node view says what is
 * missing) and is left out of the stored post, so an autosave never fails on a half-made block.
 */
function complete(type: string, attrs: Raw): boolean {
    switch (type) {
        case "embed":
            return readEmbedAttrs(attrs) !== null;
        case "gallery":
            return galleryProblem(readGalleryItems(attrs.items)) === null;
        case "productCard":
            return readId(attrs.product_id) !== null;
        case "productGrid":
            return (
                productGridProblem({
                    source: readGridSource(attrs.source),
                    productIds: readProductIds(attrs.product_ids),
                    collectionId: readId(attrs.collection_id),
                }) === null
            );
        default:
            return true;
    }
}

function node(raw: JSONContent): Out | null {
    const type = raw.type;
    if (type === undefined || !NODES.has(type) || type === "doc") return null;
    if (type === "text") {
        if (typeof raw.text !== "string" || raw.text === "") return null;
        const marks = (raw.marks ?? [])
            .map(mark)
            .filter((entry): entry is Raw => entry !== null)
            .sort((a, b) => MARK_ORDER.indexOf(a.type as string) - MARK_ORDER.indexOf(b.type as string));
        return marks.length > 0 ? { type, text: raw.text, marks } : { type, text: raw.text };
    }
    /** An image still uploading (no `media_id` yet, a `blob:` preview) is not part of the post. */
    if (type === "image" && !isPositiveId(raw.attrs?.media_id)) return null;
    if (!complete(type, raw.attrs ?? {})) return null;
    const out: Out = { type };
    const attrs = attrsOf(type, raw.attrs ?? {});
    if (attrs !== undefined) out.attrs = attrs;
    if (raw.content !== undefined) {
        const content = raw.content.map(node).filter((child): child is Out => child !== null);
        if (content.length > 0) out.content = content;
    }
    return out;
}

/**
 * The editor's `getJSON()` as the `PostDocument` the API stores. Drops everything that exists only
 * in the editor: an image's `src` / `width` / `height` / upload ids (a `blob:` preview never leaves),
 * images still uploading, shop blocks that are not complete yet (a gallery under two pictures, a card without its product, …), the link mark's `href` / `target` / `rel` / `class` (its structured link
 * stays, or one is read from a bare `href` that autolink or paste made; a link that cannot be
 * stored, such as `mailto:`, loses the mark and keeps its text), `null` attributes, empty optional
 * texts, and the defaults that say nothing (`textAlign: start`, `start: 1`, spans of 1); marks come
 * in the composer's canonical order. Unknown nodes and marks drop. The server's `checkPostDocument` remains the authority on the rest.
 */
export function stripEditorOnly(json: JSONContent): PostDocument {
    const content = (json.content ?? []).map(node).filter((child): child is Out => child !== null);
    if (content.length === 0) return emptyPostDocument();
    return { type: "doc", content } as unknown as PostDocument;
}
