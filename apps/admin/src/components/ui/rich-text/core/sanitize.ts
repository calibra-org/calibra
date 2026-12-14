import DOMPurify, { type UponSanitizeAttributeHook } from "isomorphic-dompurify";

import { ALLOWED_LINK_HREF } from "#/components/ui/rich-text-link";

import { isAllowedImageSrc, isImageAlign, isImageSize, MAX_CELL_SPAN, parseDimension, textAlignOf } from "./model";

/** Every tag the stored description may hold (see `model.ts` for the shape). */
export const RICH_TEXT_TAGS = [
    "p",
    "br",
    "h2",
    "h3",
    "h4",
    "strong",
    "em",
    "u",
    "s",
    "code",
    "pre",
    "a",
    "ul",
    "ol",
    "li",
    "blockquote",
    "hr",
    "figure",
    "img",
    "figcaption",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
] as const;

/** Every attribute, and the tags it may sit on. Values are checked in {@link checkAttribute}. */
export const RICH_TEXT_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
    href: ["a"],
    target: ["a"],
    rel: ["a"],
    src: ["img"],
    alt: ["img"],
    width: ["img"],
    height: ["img"],
    "data-size": ["figure"],
    "data-align": ["figure"],
    colspan: ["td", "th"],
    rowspan: ["td", "th"],
    style: ["p", "h2", "h3", "h4"],
};

const OPTIONS = {
    ALLOWED_TAGS: [...RICH_TEXT_TAGS],
    ALLOWED_ATTR: Object.keys(RICH_TEXT_ATTRIBUTES),
    ALLOWED_URI_REGEXP: ALLOWED_LINK_HREF,
    /**
     * DOMPurify holds every attribute outside its URI-safe list to the URI pattern, which `1200` or
     * `medium` never match. These values are checked strictly by {@link checkAttribute} instead.
     */
    ADD_URI_SAFE_ATTR: ["width", "height", "colspan", "rowspan", "data-size", "data-align", "target", "rel"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true as const,
};

/**
 * Value rules per attribute. Returns the value to keep (possibly normalised) or `null` to drop it.
 * `style` survives only as one allowed `text-align`; image and table numbers must be whole and in
 * range; an image `src` must be http(s) or a site path (no `data:` / `blob:`: never inline bytes).
 */
function checkAttribute(tag: string, name: string, value: string): string | null {
    if (!RICH_TEXT_ATTRIBUTES[name]?.includes(tag)) return null;
    switch (name) {
        case "style": {
            const align = textAlignOf(value);
            return align === null || align === "start" ? null : `text-align: ${align}`;
        }
        case "data-size":
            return isImageSize(value) ? value : null;
        case "data-align":
            return isImageAlign(value) ? value : null;
        case "width":
        case "height": {
            const number = parseDimension(value);
            return number === null ? null : String(number);
        }
        case "colspan":
        case "rowspan": {
            const number = parseDimension(value, MAX_CELL_SPAN);
            return number === null || number === 1 ? null : String(number);
        }
        case "src":
            return isAllowedImageSrc(value) ? value.trim() : null;
        case "target":
            return value === "_blank" ? value : null;
        default:
            return value;
    }
}

const attributeHook: UponSanitizeAttributeHook = (node, data) => {
    const value = checkAttribute(node.nodeName.toLowerCase(), data.attrName, data.attrValue);
    if (value === null) {
        data.keepAttr = false;
        return;
    }
    data.attrValue = value;
};

/**
 * Structural clean-up the attribute rules can't express: an image without a usable `src` (one still
 * uploading, a pasted `data:` URI) is dropped, a figure left with no image goes with it, an empty
 * caption disappears, and a figure keeps exactly one image followed by at most one caption.
 */
function tidy(root: DocumentFragment): void {
    for (const img of Array.from(root.querySelectorAll("img"))) {
        if (!img.hasAttribute("src")) img.remove();
    }
    for (const caption of Array.from(root.querySelectorAll("figcaption"))) {
        if ((caption.textContent ?? "").trim() === "" || caption.parentElement?.nodeName !== "FIGURE") caption.remove();
    }
    for (const figure of Array.from(root.querySelectorAll("figure"))) {
        const img = figure.querySelector("img");
        if (img === null) {
            figure.remove();
            continue;
        }
        const caption = figure.querySelector("figcaption");
        figure.replaceChildren(...(caption === null ? [img] : [img, caption]));
    }
}

/**
 * Sanitizes editor-produced HTML before it leaves the form, to exactly the {@link RICH_TEXT_TAGS} /
 * {@link RICH_TEXT_ATTRIBUTES} contract. The storefront re-sanitizes on render with its own
 * allowlist (`apps/web/src/lib/sanitize-html.ts`) — both layers exist because admin operators are
 * trusted but not infallible, and a compromised admin session shouldn't be able to plant `<script>`
 * on the storefront.
 *
 * The hook is added and removed around the call (synchronously), so the shared DOMPurify instance
 * is left as it was for anyone else.
 */
export function sanitizeRichText(html: string): string {
    if (html.trim() === "") return "";
    DOMPurify.addHook("uponSanitizeAttribute", attributeHook);
    let fragment: DocumentFragment;
    try {
        fragment = DOMPurify.sanitize(html, OPTIONS);
    } finally {
        DOMPurify.removeHook("uponSanitizeAttribute", attributeHook);
    }
    tidy(fragment);
    const box = fragment.ownerDocument.createElement("div");
    box.append(fragment);
    return box.innerHTML;
}
