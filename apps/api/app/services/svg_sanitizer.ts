import DOMPurify, { type UponSanitizeAttributeHook } from "isomorphic-dompurify";

/**
 * SVG ingestion guard for the media pipeline. SVG is an XML document format that can carry
 * `<script>`, event-handler attributes, `javascript:` links, embedded HTML (`<foreignObject>`) and
 * references to external resources — and the bucket serves it as `image/svg+xml`, which a browser
 * renders as an active document when the file is opened directly. Every SVG that enters the media
 * bucket (admin upload, seed asset, legacy migration) therefore goes through {@link sanitizeSvg}
 * first, and only the sanitized bytes are stored.
 *
 * **Detection** ({@link isSvgPayload}) does not trust the file name or the client's MIME type alone:
 * anything that *claims* to be SVG is checked, and so is anything whose bytes are markup while it
 * claims to be an image (an `.png` that is really XML/SVG), and any markup document whose root
 * element is `<svg>`, whatever it is called.
 *
 * **Sanitizing** runs DOMPurify with the SVG + SVG-filters profiles and, on top of it:
 *
 *  - strips the XML prolog first — the XML declaration, processing instructions (e.g. an external
 *    `xml-stylesheet`) and the `DOCTYPE` together with its internal subset, so entity declarations
 *    are dropped and never expanded (DOMPurify parses with the HTML parser, which has no DTD
 *    support either way — there is no XXE surface, external or "billion laughs");
 *  - forbids `script`, `foreignObject`, every animation element (`animate`/`set` can rewrite `href`
 *    to `javascript:` at runtime) and embedding elements;
 *  - drops every `on*` attribute, `xml:base` and unknown namespaced attributes;
 *  - keeps `href` / `xlink:href` only when it is an internal `#fragment` reference, or — on
 *    `<image>` / `<feImage>` only — an inline `data:image/(png|jpeg|gif|webp);base64` raster, so
 *    `<use>` / `<image>` can never pull in an external document;
 *  - rewrites external `url(…)` references in presentation attributes, `style` attributes and
 *    `<style>` elements to `none`, removes `@import`, and drops CSS containing backslash escapes
 *    (which could otherwise spell `url(` in a way the filter would not see).
 *
 * The result is re-serialized as a standalone XML document by {@link serialize} (only SVG-namespace
 * elements, a single `<svg>` root with its namespace declarations) — an `image/svg+xml` file must be
 * well-formed XML, which the HTML serializer does not guarantee.
 */

/** MIME type stored for every sanitized SVG. */
export const SVG_MIME = "image/svg+xml";

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

/** Extensions that claim SVG. `.svgz` is gzip — it never decodes as markup and is rejected. */
const SVG_EXTS = new Set([".svg", ".svgz"]);

/** Extensions that claim a (binary) image format — markup behind one of these is treated as SVG. */
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".tif", ".tiff", ".bmp", ".ico", ".heic"]);

/** Elements removed outright (with their content), in DOMPurify's lower-cased form. */
const FORBID_TAGS = [
    "script",
    "foreignobject",
    "iframe",
    "embed",
    "object",
    "audio",
    "video",
    "canvas",
    "animate",
    "animatecolor",
    "animatemotion",
    "animatetransform",
    "set",
    "handler",
    "listener",
];

/** Elements on which an inline raster `data:` URI is an acceptable `href`. */
const DATA_URI_ELEMENTS = new Set(["image", "feimage"]);

/** Internal fragment reference (`#id`). */
const FRAGMENT_REF = /^#[A-Za-z_][\w.:-]*$/;

/** Inline raster image — the only `data:` payload allowed (never `data:image/svg+xml`). */
const RASTER_DATA_URI = /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;

/** Why an SVG was refused. */
export type InvalidSvgReason = "not_text" | "not_svg";

/**
 * Thrown when bytes that claim (or sniff as) SVG cannot be accepted: they are not text, their root
 * element is not `<svg>`, or nothing SVG survives sanitizing. Callers map it to a 422 (upload) or
 * a failed row (migration).
 */
export class InvalidSvgError extends Error {
    readonly reason: InvalidSvgReason;

    constructor(reason: InvalidSvgReason) {
        super(reason === "not_text" ? "SVG file is not valid text" : "File is not a valid SVG image");
        this.name = "InvalidSvgError";
        this.reason = reason;
    }
}

/** Decode bytes as text, honouring a UTF-8 / UTF-16 byte-order mark. `null` when not valid text. */
function decodeText(bytes: Buffer): string | null {
    let encoding = "utf-8";
    if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = "utf-16le";
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = "utf-16be";
    try {
        const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
        return text.includes("\u0000") ? null : text.replace(/^﻿/, "");
    } catch {
        return null;
    }
}

/**
 * Remove everything before the root element: whitespace, the XML declaration, processing
 * instructions, comments and the `DOCTYPE` (internal subset included).
 */
function stripProlog(text: string): string {
    let rest = text;
    for (;;) {
        const before = rest;
        rest = rest
            .replace(/^\s+/, "")
            .replace(/^<\?[\s\S]*?\?>/, "")
            .replace(/^<!--[\s\S]*?-->/, "")
            .replace(/^<!DOCTYPE[^[>]*(?:\[[\s\S]*?\]\s*)?>/i, "");
        if (rest === before) return rest;
    }
}

/** Whether a document (prolog already stripped) starts with an `<svg>` root element. */
function startsWithSvgRoot(body: string): boolean {
    return /^<svg[\s/>]/i.test(body);
}

/** Whether the first meaningful byte is `<` (after an optional BOM and ASCII whitespace). */
function looksLikeMarkup(bytes: Buffer): boolean {
    const head = bytes.subarray(0, 512);
    if ((head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff)) {
        const text = decodeText(bytes.subarray(0, bytes.length - (bytes.length % 2)));
        return text !== null && text.trimStart().startsWith("<");
    }
    let i = head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf ? 3 : 0;
    while (i < head.length && (head[i] === 0x20 || head[i] === 0x09 || head[i] === 0x0a || head[i] === 0x0d)) i += 1;
    return head[i] === 0x3c;
}

/**
 * Whether bytes must go through {@link sanitizeSvg}: they claim SVG (MIME or extension), or they are
 * markup while claiming to be an image, or they are a markup document whose root is `<svg>`.
 */
export function isSvgPayload(bytes: Buffer, mime: string | null, ext: string | null): boolean {
    const normalizedMime = mime?.toLowerCase().trim() ?? null;
    const normalizedExt = ext?.toLowerCase() ?? null;
    if (normalizedMime === SVG_MIME || (normalizedExt !== null && SVG_EXTS.has(normalizedExt))) return true;
    if (!looksLikeMarkup(bytes)) return false;
    if (normalizedMime?.startsWith("image/") || (normalizedExt !== null && IMAGE_EXTS.has(normalizedExt))) return true;
    const text = decodeText(bytes);
    return text !== null && startsWithSvgRoot(stripProlog(text));
}

/** Whether a reference stays inside the document (or is an inline raster on an image element). */
function isSafeRef(value: string, allowDataUri: boolean): boolean {
    const ref = value.trim();
    if (FRAGMENT_REF.test(ref)) return true;
    return allowDataUri && RASTER_DATA_URI.test(ref);
}

/**
 * Neutralize CSS that could load something from outside the document: `@import` is removed and
 * every non-fragment `url(…)` / `image-set(…)` / `src(…)` becomes `none`. CSS containing a backslash
 * is dropped entirely — escapes can spell `url(` invisibly to a pattern filter.
 */
function scrubCss(css: string): string {
    if (css.includes("\\")) return "";
    return css
        .replace(/@import[^;]*;?/gi, "")
        .replace(/url\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi, (match, _quote: string, target: string) =>
            isSafeRef(target, false) ? match : "none",
        )
        .replace(/(?:-webkit-)?image-set\s*\(|\bsrc\s*\(/gi, "none(");
}

/** Per-attribute policy layered over DOMPurify's own allow-list. */
const attributeHook: UponSanitizeAttributeHook = (node, data) => {
    const name = data.attrName.toLowerCase();
    const value = data.attrValue ?? "";
    if (name.startsWith("on") || name === "xml:base" || name.startsWith("xmlns")) {
        data.keepAttr = false;
        return;
    }
    if (name.includes(":") && !name.startsWith("xlink:") && !name.startsWith("xml:")) {
        data.keepAttr = false;
        return;
    }
    if (name === "href" || name === "xlink:href") {
        if (!isSafeRef(value, DATA_URI_ELEMENTS.has(node.nodeName.toLowerCase()))) data.keepAttr = false;
        return;
    }
    /** Browsers skip whitespace + control characters inside a URL scheme (`java\tscript:`), so fold them out first. */
    const folded = Array.from(value)
        .filter((char) => char.charCodeAt(0) > 0x20 && char.trim().length > 0)
        .join("");
    if (/javascript:|vbscript:|data:/i.test(folded)) {
        data.keepAttr = false;
        return;
    }
    if (name === "style" || /url\s*\(|image-set|@import/i.test(value)) {
        const scrubbed = scrubCss(value);
        if (scrubbed.trim().length === 0) data.keepAttr = false;
        else data.attrValue = scrubbed;
    }
};

/** XML-escape text content. */
function escapeText(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** XML-escape an attribute value (double-quoted). */
function escapeAttr(value: string): string {
    return escapeText(value).replace(/"/g, "&quot;");
}

/**
 * The slice of the (jsdom) DOM the serializer reads. The api compiles without the DOM lib, so the
 * shape is declared here instead of using the global `Node` / `Element` types.
 */
interface DomNode {
    nodeType: number;
    textContent: string | null;
    childNodes: ArrayLike<DomNode>;
}

/** An element node — see {@link DomNode}. */
interface DomElement extends DomNode {
    namespaceURI: string | null;
    localName: string;
    attributes: ArrayLike<{ name: string; value: string; namespaceURI: string | null }>;
}

/** Serialization state shared across the walk. */
interface SerializeState {
    usesXlink: boolean;
}

/**
 * Serialize an SVG-namespace element subtree as XML. Non-SVG elements are dropped with their
 * content, comments are dropped, `<style>` text is CSS-scrubbed.
 */
function serialize(element: DomElement, state: SerializeState): string {
    const attrs: string[] = [];
    for (const attr of Array.from(element.attributes)) {
        if (attr.namespaceURI === XLINK_NS || attr.name.startsWith("xlink:")) state.usesXlink = true;
        attrs.push(` ${attr.name}="${escapeAttr(attr.value)}"`);
    }
    const isStyle = element.localName.toLowerCase() === "style";
    let children = "";
    for (const child of Array.from(element.childNodes)) {
        if (child.nodeType === 1) {
            const el = child as DomElement;
            if (el.namespaceURI === SVG_NS) children += serialize(el, state);
        } else if (child.nodeType === 3 || child.nodeType === 4) {
            const text = child.textContent ?? "";
            children += escapeText(isStyle ? scrubCss(text) : text);
        }
    }
    const open = `<${element.localName}${attrs.join("")}`;
    return children.length === 0 ? `${open}/>` : `${open}>${children}</${element.localName}>`;
}

/**
 * Sanitize SVG bytes and return a standalone, well-formed SVG document (UTF-8). Throws
 * {@link InvalidSvgError} when the bytes are not text, the root element is not `<svg>`, or the
 * sanitized output is not exactly one `<svg>` element.
 */
export function sanitizeSvg(bytes: Buffer): Buffer {
    const text = decodeText(bytes);
    if (text === null) throw new InvalidSvgError("not_text");
    const body = stripProlog(text);
    if (!startsWithSvgRoot(body)) throw new InvalidSvgError("not_svg");

    /** The hook is registered for this synchronous call only, so it never leaks into other DOMPurify users. */
    DOMPurify.addHook("uponSanitizeAttribute", attributeHook);
    let fragment: DomNode;
    try {
        fragment = DOMPurify.sanitize(body, {
            USE_PROFILES: { svg: true, svgFilters: true },
            ADD_TAGS: ["use"],
            FORBID_TAGS,
            RETURN_DOM_FRAGMENT: true,
        }) as unknown as DomNode;
    } finally {
        DOMPurify.removeHook("uponSanitizeAttribute", attributeHook);
    }

    const roots = Array.from(fragment.childNodes).filter(
        (node) => node.nodeType === 1 || (node.nodeType === 3 && (node.textContent ?? "").trim().length > 0),
    );
    const root = roots[0] as DomElement | undefined;
    if (roots.length !== 1 || root?.nodeType !== 1 || root.namespaceURI !== SVG_NS || root.localName !== "svg") {
        throw new InvalidSvgError("not_svg");
    }

    const state: SerializeState = { usesXlink: false };
    const markup = serialize(root, state);
    const namespaces = ` xmlns="${SVG_NS}"${state.usesXlink ? ` xmlns:xlink="${XLINK_NS}"` : ""}`;
    return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<svg${namespaces}${markup.slice("<svg".length)}`, "utf8");
}
