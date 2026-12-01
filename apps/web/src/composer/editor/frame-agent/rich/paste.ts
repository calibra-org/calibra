/**
 * Paste cleanup for the in-place rich-text writer (pure, string level, runs before ProseMirror reads
 * the clipboard). The writer's schema is the real gate: only headings, paragraphs, quotes, lists,
 * dividers, bold, italic and links exist, so every other element, style and attribute is dropped
 * when ProseMirror parses the paste, and the stored document goes through the package's validator
 * after that. This step removes what would otherwise leak through as TEXT (style sheets, scripts,
 * Word's conditional comments and list bullets), drops embedded media, turns Word's fake lists
 * into real ones, line breaks into spaces (a paragraph is one line of runs), and strips the
 * invisible characters the validator refuses (bidi overrides and isolates, control characters).
 * Persian text, the zero-width non-joiner and the direction marks LRM / RLM are kept.
 */

/** Elements dropped together with everything inside them. */
const DROP_WITH_CONTENT = [
    "script",
    "style",
    "head",
    "title",
    "template",
    "noscript",
    "iframe",
    "frame",
    "frameset",
    "object",
    "embed",
    "applet",
    "svg",
    "math",
    "video",
    "audio",
    "canvas",
    "picture",
    "map",
    "select",
    "textarea",
    "button",
    "form",
    "xml",
];

/** Empty elements dropped (images and other embeds, form controls, document metadata). */
const DROP_VOID = ["img", "image", "input", "meta", "link", "source", "track", "area", "base", "col", "wbr", "param", "keygen"];

/** Bidi overrides / embeddings / isolates and control characters (tab, line feed and carriage return excepted). */
// oxlint-disable-next-line no-control-regex -- matching control characters is the point: they are stripped
const INVISIBLE = /[\u202A-\u202E\u2066-\u2069\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

/** Plain text from the clipboard (or the text inside pasted HTML) without the characters the validator refuses. */
export function cleanPastedText(text: string): string {
    return text.replace(INVISIBLE, "").replace(/[\u2028\u2029]/g, "\n");
}

/** `tag`'s opening tag (with its attributes) as a pattern part. */
const open = (tag: string) => `<${tag}\\b[^>]*>`;

function dropElements(html: string): string {
    let out = html;
    for (const tag of DROP_WITH_CONTENT) {
        out = out.replace(new RegExp(`${open(tag)}[\\s\\S]*?<\\/${tag}\\s*>`, "gi"), "");
        /** An unclosed one (a truncated clipboard) takes the rest with it. */
        out = out.replace(new RegExp(`${open(tag)}[\\s\\S]*$`, "i"), "");
    }
    out = out.replace(new RegExp(`<(?:${DROP_VOID.join("|")})\\b[^>]*>`, "gi"), "");
    /** Word's `<o:p>` holds a stray non-breaking space; other namespaced tags (`v:shape`, `w:…`) go, their text stays. */
    out = out.replace(/<o:p\b[^>]*>[\s\S]*?<\/o:p\s*>/gi, "");
    out = out.replace(/<\/?[a-z]+:[a-z][\w-]*\b[^>]*>/gi, "");
    return out;
}

/** Event handler attributes, `javascript:` / `data:` URLs and inline frames' sources never survive. */
function dropDangerousAttributes(html: string): string {
    return html
        .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
        .replace(/\s+(?:href|src|xlink:href|action|formaction)\s*=\s*(["']?)\s*(?:javascript|vbscript|data):[^"'\s>]*\1/gi, "");
}

/** Where the `<span>` opened at `start` closes (its matching `</span>`), or -1. */
function spanEnd(html: string, start: number): number {
    const tag = /<(\/?)span\b[^>]*>/gi;
    tag.lastIndex = start;
    let depth = 0;
    for (let match = tag.exec(html); match; match = tag.exec(html)) {
        depth += match[1] ? -1 : 1;
        if (depth === 0) return match.index + match[0].length;
    }
    return -1;
}

/** A Word list paragraph's bullet (`·`, `1.`, `a)`) and its content without it. */
function wordListItem(inner: string): { ordered: boolean; content: string } {
    const ignore = /<span\b[^>]*mso-list:\s*ignore[^>]*>/i.exec(inner);
    if (!ignore) return { ordered: false, content: inner };
    const end = spanEnd(inner, ignore.index);
    if (end < 0) return { ordered: false, content: inner };
    const marker = inner
        .slice(ignore.index, end)
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;|\s/g, "")
        .trim();
    const ordered = /^[\p{N}\p{L}]{1,4}[.)-]$/u.test(marker) && !/^[o§·•▪]$/u.test(marker);
    return { ordered, content: inner.slice(0, ignore.index) + inner.slice(end) };
}

/**
 * Word writes lists as paragraphs with an `mso-list` style and a typed bullet; consecutive ones
 * become one real list (nesting flattens: the model has one list level).
 */
function wordLists(html: string): string {
    const paragraph = /<p\b([^>]*)>([\s\S]*?)<\/p\s*>/gi;
    let out = "";
    let last = 0;
    let list: { ordered: boolean; items: string[] } | null = null;
    const close = () => {
        if (!list) return "";
        const tag = list.ordered ? "ol" : "ul";
        const markup = `<${tag}>${list.items.map((item) => `<li><p>${item}</p></li>`).join("")}</${tag}>`;
        list = null;
        return markup;
    };
    for (let match = paragraph.exec(html); match; match = paragraph.exec(html)) {
        const gap = html.slice(last, match.index);
        const isItem = /mso-list:\s*(?!none)[^;"']*l\d/i.test(match[1] ?? "");
        /** Whitespace between two items of one list is dropped; anything else ends the list. */
        if (!(isItem && list && gap.trim() === "")) out += close() + gap;
        last = match.index + match[0].length;
        if (!isItem) {
            out += match[0];
            continue;
        }
        const item = wordListItem(match[2] ?? "");
        if (list && list.ordered !== item.ordered) out += close();
        list ??= { ordered: item.ordered, items: [] };
        list.items.push(item.content);
    }
    out += close();
    return out + html.slice(last);
}

/** Pasted HTML (Word, Google Docs, a web page) reduced to what the writer's schema should read. */
export function cleanPastedHtml(html: string): string {
    let out = html.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
    /** Word's "downlevel-revealed" conditionals (`<![if !supportLists]>`): the markers go, the content stays. */
    out = out.replace(/<!\[(?:end)?if[^\]]*\]>/gi, "").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
    out = dropElements(out);
    out = out.replace(/<br\b[^>]*>/gi, " ");
    out = wordLists(out);
    out = dropDangerousAttributes(out);
    return cleanPastedText(out);
}
