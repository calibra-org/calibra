import { ALLOWED_LINK_HREF } from "#/components/ui/rich-text-link";

import { textAlignOf } from "./model";

/**
 * Paste hygiene for the rich-text editor (tiptap's `transformPastedHTML`). Word, Google Docs and web
 * pages put presentation in the clipboard — fonts, colours, classes, `mso-*` styles, wrapper spans,
 * comment blocks — and keep structure (headings, lists, tables, emphasis) in a dozen dialects. This
 * keeps the structure in the editor's own vocabulary and drops the rest, so a paste looks like the
 * shop's description and not like the document it came from.
 *
 * - Our own copy (ProseMirror marks it with `data-pm-slice`) passes through untouched: cut and
 *   paste inside the editor must keep images, sizes and captions.
 * - Bold / italic / underline / strike expressed as inline styles (Google Docs' `font-weight:700`
 *   spans) become `<strong>` / `<em>` / `<u>` / `<s>` before every style is dropped.
 * - Word's fake lists (`MsoListParagraph` paragraphs with a typed bullet) become real lists.
 * - `h1` becomes `h2` and `h5` / `h6` become `h4`; only a centred paragraph keeps its alignment.
 * - Images are dropped: a `data:` URI must never be stored inline, and a remote one would hotlink
 *   another site. Image *files* in the clipboard are uploaded to the media library instead.
 * - Links survive only with an address the sanitizer would keep.
 * - Empty paragraphs (Word's `<p>&nbsp;</p>` spacers) are removed.
 *
 * A preset that needs more passes options through {@link cleanPastedHtmlWith}.
 */
export function cleanPastedHtml(html: string): string {
    return cleanPastedHtmlWith(html, {});
}

/**
 * {@link cleanPastedHtml} with options. `images: "remote"` (the blog post) keeps `<img>` with an
 * `http(s)` source and its alt text, where it stands, for the post's paste to import into the
 * media library; `data:` and every other source still go.
 */
export function cleanPastedHtmlWith(html: string, options: CleanPasteOptions): string {
    if (isEditorCopy(html)) return html;
    const remoteImages = options.images === "remote";
    const doc = new DOMParser().parseFromString(html, "text/html");
    const body = doc.body;

    removeAll(body, remoteImages ? `${DROPPED}, source` : `${DROPPED}, picture, img`);
    removeComments(body);
    convertWordLists(body);
    convertStyledInline(body);

    for (const element of Array.from(body.querySelectorAll("*"))) {
        cleanElement(element, remoteImages, options.hints === true);
    }
    removeEmptyBlocks(body);
    return body.innerHTML;
}

export interface CleanPasteOptions {
    /** `drop` (default): no image survives. `remote`: `http(s)` images stay for an import. */
    images?: "drop" | "remote";
    /**
     * Keep the structure hints a reader of the cleaned HTML needs beyond the tags: `start` on an
     * `<ol>` (a list an answer interrupted with a code block goes on at 3) and `data-language` on
     * a `<pre>`. Off by default: the description and the post never store them.
     */
    hints?: boolean;
}

/** Whether `html` is the editor's own copy (ProseMirror marks it with `data-pm-slice`). */
export function isEditorCopy(html: string): boolean {
    return html.includes("data-pm-slice");
}

/**
 * Whether a clipboard's HTML carries text of its own. Word (and other office apps) put a rendered
 * picture of the copied selection in the clipboard's files beside the HTML; when the HTML has text,
 * that picture is a stand-in and the HTML is the paste. A copied image alone (`<img>`, no text)
 * leaves the file to be uploaded.
 */
export function clipboardHtmlHasText(html: string): boolean {
    if (html.trim() === "") return false;
    const body = new DOMParser().parseFromString(html, "text/html").body;
    removeAll(body, "script, style, title, template, noscript");
    return (body.textContent ?? "").replace(/[\s\u00a0\u200b]/g, "") !== "";
}

/** Elements removed with their content whatever the options. */
const DROPPED =
    "script, style, meta, link, title, template, noscript, iframe, object, embed, video, audio, svg, canvas, form, input, button, select, textarea, colgroup, col";

/** An image source the post may import: an absolute `http(s)` address. */
const REMOTE_IMAGE_SRC = /^https?:\/\/[^\s]+$/i;

/** Plain text → paragraphs (blank-line or line separated), for paste-as-plain-text. */
export function plainTextToHtml(text: string): string {
    return text
        .replace(/\r\n?/g, "\n")
        .split(/\n/)
        .map((line) => line.trim())
        .filter((line) => line !== "")
        .map((line) => `<p>${escapeText(line)}</p>`)
        .join("");
}

function escapeText(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const RENAME: Record<string, string> = { H1: "h2", H5: "h4", H6: "h4", B: "strong", I: "em", STRIKE: "s", DEL: "s", INS: "u" };

/** Elements whose tag the editor understands; everything else is unwrapped (its content kept). */
const KEEP = new Set([
    "P",
    "BR",
    "H2",
    "H3",
    "H4",
    "STRONG",
    "EM",
    "U",
    "S",
    "CODE",
    "PRE",
    "A",
    "UL",
    "OL",
    "LI",
    "BLOCKQUOTE",
    "HR",
    "TABLE",
    "THEAD",
    "TBODY",
    "TFOOT",
    "TR",
    "TH",
    "TD",
]);

const ALIGNABLE = new Set(["P", "H2", "H3", "H4"]);

const BLOCK_CHILD = "p, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, pre, div, hr, section, article";

function removeAll(root: Element, selector: string): void {
    for (const element of Array.from(root.querySelectorAll(selector))) element.remove();
}

function removeComments(root: Element): void {
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
    const comments: Node[] = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    for (const comment of comments) comment.parentNode?.removeChild(comment);
}

function unwrap(element: Element): void {
    element.replaceWith(...Array.from(element.childNodes));
}

function rename(element: Element, tag: string): Element {
    const next = element.ownerDocument.createElement(tag);
    for (const attribute of Array.from(element.attributes)) next.setAttribute(attribute.name, attribute.value);
    next.append(...Array.from(element.childNodes));
    element.replaceWith(next);
    return next;
}

function wrapChildren(element: Element, tag: string): void {
    const wrapper = element.ownerDocument.createElement(tag);
    wrapper.append(...Array.from(element.childNodes));
    element.append(wrapper);
}

/**
 * Inline styles that carry meaning → semantic tags (Google Docs writes bold as a styled span, and
 * wraps the whole paste in `<b style="font-weight:normal">`, which must not bold everything).
 */
function convertStyledInline(root: Element): void {
    for (const element of Array.from(root.querySelectorAll("[style]"))) {
        const style = (element.getAttribute("style") ?? "").toLowerCase();
        if (element.tagName === "B" && /font-weight\s*:\s*(normal|400)/.test(style)) {
            element.removeAttribute("style");
            unwrap(element);
            continue;
        }
        if (element.tagName !== "SPAN") continue;
        if (/font-weight\s*:\s*(bold|[6-9]00)/.test(style)) wrapChildren(element, "strong");
        if (/font-style\s*:\s*italic/.test(style)) wrapChildren(element, "em");
        if (/text-decoration[^;]*underline/.test(style)) wrapChildren(element, "u");
        if (/text-decoration[^;]*line-through/.test(style)) wrapChildren(element, "s");
    }
}

/** Word's list item marker: `<span style="mso-list:Ignore">1.<span>&nbsp;</span></span>`. */
function isWordListParagraph(element: Element): boolean {
    if (element.tagName !== "P") return false;
    const className = element.getAttribute("class") ?? "";
    const style = element.getAttribute("style") ?? "";
    return /MsoListParagraph/i.test(className) || /mso-list\s*:/i.test(style);
}

function convertWordLists(root: Element): void {
    let current: Element | null = null;
    for (const paragraph of Array.from(root.querySelectorAll("p"))) {
        if (!isWordListParagraph(paragraph)) {
            current = null;
            continue;
        }
        const marker = paragraph.querySelector('[style*="mso-list" i]');
        const markerText = (marker?.textContent ?? "").replace(/\s| /g, "");
        marker?.remove();
        const ordered = /^(\d+|[a-z]{1,3}|[ivxlc]+)[.)]$/i.test(markerText);
        const tag = ordered ? "OL" : "UL";
        if (current === null || current.tagName !== tag || current.nextElementSibling !== paragraph) {
            current = paragraph.ownerDocument.createElement(tag.toLowerCase());
            paragraph.before(current);
        }
        const item = paragraph.ownerDocument.createElement("li");
        item.append(...Array.from(paragraph.childNodes));
        current.append(item);
        paragraph.remove();
    }
}

function cleanElement(source: Element, remoteImages: boolean, hints: boolean): void {
    let element = source;
    if (!element.isConnected) return;
    if (element.tagName === "IMG") return cleanImage(element, remoteImages);
    const renamed = RENAME[element.tagName];
    if (renamed) element = rename(element, renamed);
    if (element.tagName === "DIV") {
        if (element.querySelector(BLOCK_CHILD) === null) element = rename(element, "p");
        else return unwrap(element);
    }
    if (!KEEP.has(element.tagName)) return unwrap(element);

    const align = ALIGNABLE.has(element.tagName) ? textAlignOf(element.getAttribute("style")) : null;
    const centered = align === "center" || /text-align\s*:\s*center/i.test(element.getAttribute("style") ?? "");
    const href = element.tagName === "A" ? (element.getAttribute("href") ?? "").trim() : "";
    const spans = ["TD", "TH"].includes(element.tagName)
        ? [element.getAttribute("colspan"), element.getAttribute("rowspan")]
        : [null, null];
    const start = hints && element.tagName === "OL" ? (element.getAttribute("start") ?? "").trim() : "";
    const language = hints && element.tagName === "PRE" ? (element.getAttribute("data-language") ?? "").trim() : "";

    for (const attribute of Array.from(element.attributes)) element.removeAttribute(attribute.name);

    if (ALIGNABLE.has(element.tagName) && centered) element.setAttribute("style", "text-align: center");
    if (element.tagName === "A") {
        if (href === "" || href.startsWith("//") || !ALLOWED_LINK_HREF.test(href)) return unwrap(element);
        element.setAttribute("href", href);
    }
    if (spans[0]) element.setAttribute("colspan", spans[0]);
    if (spans[1]) element.setAttribute("rowspan", spans[1]);
    if (/^\d{1,4}$/.test(start)) element.setAttribute("start", start);
    if (/^[A-Za-z0-9_+-]{1,20}$/.test(language)) element.setAttribute("data-language", language);
}

/** An image the post keeps: its `http(s)` source and alt text, nothing else. */
function cleanImage(element: Element, remoteImages: boolean): void {
    const src = (element.getAttribute("src") ?? "").trim();
    if (!remoteImages || !REMOTE_IMAGE_SRC.test(src)) return element.remove();
    const alt = (element.getAttribute("alt") ?? "").trim();
    for (const attribute of Array.from(element.attributes)) element.removeAttribute(attribute.name);
    element.setAttribute("src", src);
    if (alt !== "") element.setAttribute("alt", alt);
}

/**
 * A paragraph or heading with nothing but whitespace, `&nbsp;` or a `<br>` in it is spacing, not
 * content (Word's `<p>&nbsp;</p>`, Google Docs' `<br>` between paragraphs); so is a `<br>` sitting
 * directly between blocks.
 */
function removeEmptyBlocks(root: Element): void {
    for (const element of Array.from(root.querySelectorAll("p, h2, h3, h4"))) {
        if (element.closest("td, th, li") !== null || element.querySelector("img") !== null) continue;
        if ((element.textContent ?? "").replace(/[\s ​]/g, "") === "") element.remove();
    }
    for (const br of Array.from(root.children)) {
        if (br.tagName === "BR") br.remove();
    }
}
