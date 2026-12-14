import { readLink } from "@raayti/links";
import type { JSONContent } from "@tiptap/react";

import { linkFromAddress } from "./link";
import { CODE_LANGUAGES, emptyPostDocument, POST_MARKS, POST_NODES, type PostDocument } from "./post-model";

type Raw = Record<string, unknown>;
type Out = { type: string; attrs?: Raw; content?: Out[]; marks?: Raw[]; text?: string };

const NODES = new Set<string>(POST_NODES);
const MARKS = new Set<string>(POST_MARKS);
/** Marks in the composer's canonical order (the editor's schema orders them its own way). */
const MARK_ORDER: readonly string[] = POST_MARKS;

function isPositiveId(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** A non-empty string attribute, or nothing (empty optional texts are omitted, like the server does). */
function text(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() !== "" ? value : undefined;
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
        case "image":
            return compact({
                media_id: attrs.media_id,
                alt: typeof attrs.alt === "string" ? attrs.alt : "",
                caption: text(attrs.caption),
                size: attrs.size,
                align: attrs.align,
            });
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
 * images still uploading, the link mark's `href` / `target` / `rel` / `class` (its structured link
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
