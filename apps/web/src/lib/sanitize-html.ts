/**
 * Allowlist HTML sanitizer for operator-authored rich text (product descriptions, purchase notes).
 * Runs on the server before `dangerouslySetInnerHTML`. It rebuilds the markup rather than filtering
 * it: every tag is re-emitted from its parsed name with only allowlisted attributes, every attribute
 * value is re-escaped, and every text run is re-escaped — so nothing the input smuggles in (event
 * handlers, `javascript:` URLs, `<script>`, unbalanced quotes) survives. Unknown tags are dropped but
 * their text is kept; the content of dangerous containers (`script`, `style`, …) is dropped whole.
 */

const ALLOWED_TAGS = new Set([
    "p",
    "br",
    "hr",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "small",
    "sub",
    "sup",
    "mark",
    "span",
    "div",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "ul",
    "ol",
    "li",
    "blockquote",
    "code",
    "pre",
    "a",
    "img",
    "table",
    "thead",
    "tbody",
    "tfoot",
    "tr",
    "th",
    "td",
    "caption",
    "figure",
    "figcaption",
]);

/** Headings are demoted by one level: the page owns the single `<h1>` (the product name). */
const RENAMED_TAGS: Record<string, string> = { h1: "h2" };

const VOID_TAGS = new Set(["br", "hr", "img"]);

/** Containers whose whole content is dropped, not just the tag. */
const DROP_CONTENT = new Set([
    "script",
    "style",
    "iframe",
    "object",
    "embed",
    "noscript",
    "template",
    "svg",
    "math",
    "textarea",
    "select",
]);

const ALLOWED_ATTRS: Record<string, Set<string>> = {
    a: new Set(["href", "title"]),
    img: new Set(["src", "alt", "width", "height"]),
    td: new Set(["colspan", "rowspan"]),
    th: new Set(["colspan", "rowspan", "scope"]),
    ol: new Set(["start"]),
    /** The admin editor's image block: `<figure data-size data-align><img><figcaption>`. */
    figure: new Set(["data-size", "data-align"]),
    /** Only as a single `text-align` (see {@link checkValue}). */
    p: new Set(["style"]),
    h2: new Set(["style"]),
    h3: new Set(["style"]),
    h4: new Set(["style"]),
};

const URL_ATTRS = new Set(["href", "src"]);

/** Enumerated values of the editor's image block; anything else is dropped. */
const ENUMS: Record<string, Set<string>> = {
    "data-size": new Set(["small", "medium", "full"]),
    "data-align": new Set(["start", "center", "end"]),
};

const NUMERIC_ATTRS = new Set(["width", "height", "colspan", "rowspan", "start"]);

/**
 * Value rules for the non-URL attributes. `style` survives only as one logical `text-align`
 * (`center` / `end`; `start` is the default) re-emitted from the parsed keyword, so no other CSS —
 * and nothing that could carry a URL or an expression — gets through. Numbers must be plain whole
 * numbers; enumerations must be one of their values. `null` drops the attribute.
 */
function checkValue(name: string, value: string): string | null {
    if (name === "style") {
        const match = /^\s*text-align\s*:\s*(center|end)\s*;?\s*$/i.exec(value);
        return match ? `text-align: ${match[1]!.toLowerCase()}` : null;
    }
    const allowed = ENUMS[name];
    if (allowed) return allowed.has(value) ? value : null;
    if (NUMERIC_ATTRS.has(name)) return /^\d{1,5}$/.test(value.trim()) ? value.trim() : null;
    return value;
}

/** Closing markup per tag: a table closes its scroll wrapper too (see {@link openTag}). */
function closeTag(tag: string): string {
    return tag === "table" ? "</table></div>" : `</${tag}>`;
}

/**
 * Opening markup per tag. A table is wrapped in a `rich-table` box that scrolls sideways, so a
 * wide table never widens the page on a phone; the class is ours, never the input's.
 */
function openTag(tag: string, attrs: string): string {
    return tag === "table" ? `<div class="rich-table"><table${attrs}>` : `<${tag}${attrs}>`;
}

function escapeText(text: string): string {
    return text
        .replace(/&(?!(?:[a-z]+|#\d+|#x[\da-f]+);)/gi, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

function escapeAttr(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Decode the entities a URL could hide a scheme behind (`&#106;avascript:`), for the scheme check only. */
function decodeForCheck(value: string): string {
    return (
        value
            .replace(/&#x([\da-f]+);?/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
            .replace(/&#(\d+);?/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
            .replace(/&colon;/gi, ":")
            // oxlint-disable-next-line no-control-regex -- stripping control characters is the point: browsers ignore them inside a URL scheme (java\tscript:)
            .replace(/[\u0000-\u0020\u007f-\u009f]/g, "")
            .toLowerCase()
    );
}

/** Only absolute http(s)/mailto/tel URLs or same-site paths/fragments are kept. */
function safeUrl(value: string, attr: string): string | null {
    const probe = decodeForCheck(value.trim());
    if (probe.startsWith("//")) return null;
    if (/^[a-z][a-z\d+.-]*:/.test(probe)) {
        const allowed = attr === "src" ? /^https?:/ : /^(?:https?|mailto|tel):/;
        return allowed.test(probe) ? value.trim() : null;
    }
    return value.trim();
}

const ATTR_RE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function cleanAttributes(tag: string, raw: string): string {
    const allowed = ALLOWED_ATTRS[tag];
    if (!allowed) return "";
    const out: string[] = [];
    for (const match of raw.matchAll(ATTR_RE)) {
        const name = match[1]!.toLowerCase();
        if (!allowed.has(name)) continue;
        let value = match[2] ?? match[3] ?? match[4] ?? "";
        if (URL_ATTRS.has(name)) {
            const url = safeUrl(value, name);
            if (url === null) continue;
            value = url;
        } else {
            const checked = checkValue(name, value);
            if (checked === null) continue;
            value = checked;
        }
        out.push(`${name}="${escapeAttr(value)}"`);
    }
    if (tag === "a") out.push('rel="nofollow noopener noreferrer"');
    if (tag === "img") out.push('loading="lazy" decoding="async"');
    return out.length > 0 ? ` ${out.join(" ")}` : "";
}

const TOKEN_RE = /<!--[\s\S]*?(?:-->|$)|<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>|<[!?][^>]*>?/g;

/** Sanitize an HTML fragment to the allowlist. Returns `""` for empty input. */
export function sanitizeHtml(input: string | null | undefined): string {
    if (!input) return "";
    let out = "";
    let last = 0;
    let dropping: string | null = null;
    const open: string[] = [];

    for (const match of input.matchAll(TOKEN_RE)) {
        const index = match.index ?? 0;
        if (dropping === null && index > last) out += escapeText(input.slice(last, index));
        last = index + match[0].length;

        const rawName = match[1]?.toLowerCase();
        if (!rawName) continue;
        const closing = match[0].startsWith("</");

        if (dropping !== null) {
            if (closing && rawName === dropping) dropping = null;
            continue;
        }
        if (DROP_CONTENT.has(rawName)) {
            if (!closing && !match[0].endsWith("/>")) dropping = rawName;
            continue;
        }
        const tag = RENAMED_TAGS[rawName] ?? rawName;
        if (!ALLOWED_TAGS.has(tag)) continue;

        if (closing) {
            if (VOID_TAGS.has(tag)) continue;
            const at = open.lastIndexOf(tag);
            if (at === -1) continue;
            while (open.length > at) out += closeTag(open.pop()!);
            continue;
        }
        out += openTag(tag, cleanAttributes(tag, match[2] ?? ""));
        if (!VOID_TAGS.has(tag)) open.push(tag);
    }
    if (dropping === null && last < input.length) out += escapeText(input.slice(last));
    while (open.length > 0) out += closeTag(open.pop()!);
    return out;
}

/** Plain text of an HTML fragment (for meta descriptions and card excerpts). */
export function htmlToText(input: string | null | undefined): string {
    if (!input) return "";
    return input
        .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/\s+/g, " ")
        .trim();
}
