import { cleanPastedHtmlWith, isEditorCopy } from "#/components/ui/rich-text/core/paste";

/**
 * How deeply lists may nest in a post (the composer's `POST_LIMITS.listDepth`; the editor's
 * `POST_LIST_MAX_DEPTH`). Kept here as a plain number so this module stays free of the editor.
 */
export const PASTE_LIST_MAX_DEPTH = 4;

/** The containers that hold only paragraphs and lists in a post. */
const NARROW_CONTAINERS = "li, td, th, blockquote";

/**
 * The blog post's paste rules on top of the editor's shared paste cleaning
 * (`cleanPastedHtml`: styles, classes, `<font>` and `<span>` wrappers, Google Docs' bold-normal
 * wrapper, Word's `mso-*` fake lists and conditional comments, `h1` → `h2`, `h5` / `h6` → `h4`,
 * bold / italic spans → marks, unknown tags unwrapped, tables kept, links only with a safe address).
 * The post adds:
 *
 * - Remote images stay (`http(s)` only, with their alt text) and move out to the top level, right
 *   after the block they sat in, because a post image is a top-level block; the editor's paste
 *   then imports each through the media library and drops the ones that fail.
 * - A heading inside a list item, table cell or quote becomes a bold paragraph: those hold only
 *   paragraphs and lists in a post.
 * - Lists nested deeper than {@link PASTE_LIST_MAX_DEPTH} are flattened into the deepest allowed
 *   level, so the server never refuses the paste's depth.
 *
 * Links keep their address; the post's link mark resolves it (a shop URL becomes a structured
 * shop link, any other `http(s)` address a `url` link, anything else loses the link and keeps the
 * text). The editor's own copy passes through untouched. Pure DOM work, no editor import.
 */
export function cleanPostPastedHtml(html: string): string {
    if (isEditorCopy(html)) return html;
    const cleaned = cleanPastedHtmlWith(html, { images: "remote" });
    const body = new DOMParser().parseFromString(cleaned, "text/html").body;
    hoistImages(body);
    demoteNestedHeadings(body);
    flattenDeepLists(body);
    unwrapLinkUnderline(body);
    wrapLooseText(body);
    return body.innerHTML;
}

/** Google Docs underlines every link with a span (now `<u>`); a link is underlined already. */
function unwrapLinkUnderline(root: Element): void {
    for (const underline of Array.from(root.querySelectorAll("a > u:only-child"))) {
        underline.replaceWith(...Array.from(underline.childNodes));
    }
}

/** Text left at the top level (a web page's image caption, an unwrapped `<section>`) becomes its own paragraph. */
function wrapLooseText(root: Element): void {
    let paragraph: Element | null = null;
    for (const child of Array.from(root.childNodes)) {
        const inline = child.nodeType === Node.TEXT_NODE || (child instanceof Element && INLINE.has(child.tagName));
        if (!inline) {
            paragraph = null;
            continue;
        }
        if (paragraph === null) {
            if (child.nodeType === Node.TEXT_NODE && (child.textContent ?? "").trim() === "") continue;
            paragraph = root.ownerDocument.createElement("p");
            child.before(paragraph);
        }
        paragraph.append(child);
    }
}

/** The inline tags the shared cleaning keeps. */
const INLINE = new Set(["STRONG", "EM", "U", "S", "CODE", "A", "BR"]);

/** The element's ancestor (or itself) that is a direct child of `root`. */
function topLevelOf(element: Element, root: Element): Element {
    let current = element;
    while (current.parentElement !== null && current.parentElement !== root) current = current.parentElement;
    return current;
}

/** Moves every image that sits inside a block to the top level, after that block, keeping their order. */
function hoistImages(root: Element): void {
    const lastMoved = new Map<Element, Element>();
    for (const image of Array.from(root.querySelectorAll("img"))) {
        if (image.parentElement === root) continue;
        const block = topLevelOf(image, root);
        const parent = image.parentElement;
        (lastMoved.get(block) ?? block).after(image);
        lastMoved.set(block, image);
        if (parent !== null && parent !== root) removeIfEmpty(parent, root);
    }
}

/**
 * Removes `element` (and then its emptied ancestors) when nothing but whitespace is left in it. A
 * table cell stays (empty) so the row keeps its columns.
 */
function removeIfEmpty(element: Element, root: Element): void {
    let current: Element | null = element;
    while (current !== null && current !== root && current.tagName !== "TD" && current.tagName !== "TH") {
        const empty = (current.textContent ?? "").replace(/[\s​]/g, "") === "" && current.querySelector("img, hr, table") === null;
        if (!empty) return;
        const parent: Element | null = current.parentElement;
        current.remove();
        current = parent;
    }
}

function demoteNestedHeadings(root: Element): void {
    for (const heading of Array.from(root.querySelectorAll("h2, h3, h4"))) {
        if (heading.parentElement?.closest(NARROW_CONTAINERS) == null) continue;
        const paragraph = heading.ownerDocument.createElement("p");
        const strong = heading.ownerDocument.createElement("strong");
        strong.append(...Array.from(heading.childNodes));
        paragraph.append(strong);
        heading.replaceWith(paragraph);
    }
}

/** How many lists enclose `list`, itself included. */
function listDepth(list: Element): number {
    let depth = 0;
    for (let current: Element | null = list; current !== null; current = current.parentElement) {
        if (current.tagName === "UL" || current.tagName === "OL") depth += 1;
    }
    return depth;
}

/**
 * A list deeper than the limit gives its items to the list above it, right after the item it hung
 * from; deepest first, so a ten-level paste lands as items of the fourth level.
 */
function flattenDeepLists(root: Element): void {
    const lists = Array.from(root.querySelectorAll("ul, ol")).reverse();
    for (const list of lists) {
        if (listDepth(list) <= PASTE_LIST_MAX_DEPTH) continue;
        const item = list.parentElement?.closest("li");
        if (item == null) continue;
        let anchor: Element = item;
        for (const child of Array.from(list.children)) {
            if (child.tagName !== "LI") continue;
            anchor.after(child);
            anchor = child;
        }
        list.remove();
    }
}
