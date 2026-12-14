import { READING_WPM, type PostDocument, type PostInline, type PostNode } from "./model";
import { walkPost } from "./walk";

/**
 * Text measures of a post: plain text, word count, reading time and the automatic excerpt. Words
 * split on whitespace only, so a zero-width non-joiner inside a Persian word (می‌شود) keeps it one
 * word, exactly like the admin editor's counter.
 */

const TEXTBLOCKS = new Set<PostNode["type"]>(["paragraph", "heading", "codeBlock"]);

function inlineText(content: readonly PostInline[] | undefined, hardBreak: string): string {
    return (content ?? []).map((node) => (node.type === "text" ? node.text : hardBreak)).join("");
}

/** The document's text, one line per paragraph, heading and code block (hard breaks become newlines). */
export function postPlainText(doc: PostDocument | null | undefined): string {
    const lines: string[] = [];
    walkPost(doc, (node) => {
        if (TEXTBLOCKS.has(node.type)) lines.push(inlineText((node as { content?: PostInline[] }).content, "\n"));
    });
    return lines.filter((line) => line.trim() !== "").join("\n");
}

/** Words of a text: whitespace-separated runs (ZWNJ is not whitespace). */
export function countWords(text: string): number {
    const trimmed = text.trim();
    return trimmed === "" ? 0 : trimmed.split(/\s+/u).filter(Boolean).length;
}

/** Words in the document's text. */
export function postWordCount(doc: PostDocument | null | undefined): number {
    return countWords(postPlainText(doc));
}

/** Minutes to read `words` words: 200 a minute in Persian, 230 in English, at least one. */
export function postReadingMinutes(words: number, locale: string): number {
    const wpm = locale === "en" ? READING_WPM.en : READING_WPM.fa;
    return Math.max(1, Math.ceil(Math.max(0, words) / wpm));
}

/**
 * The automatic excerpt: the first paragraph with text (in document order, lists and callouts
 * included), spaces collapsed, cut at a word boundary to at most `max` characters with `…`.
 */
export function postExcerpt(doc: PostDocument | null | undefined, max = 160): string {
    let found = "";
    walkPost(doc, (node) => {
        if (found !== "" || node.type !== "paragraph") return;
        found = inlineText(node.content, " ").replace(/\s+/g, " ").trim();
    });
    return cutAtWord(found, max);
}

/** `text` when it fits in `max` characters, else its longest word-boundary prefix plus `…`. */
export function cutAtWord(text: string, max: number): string {
    const chars = Array.from(text);
    if (chars.length <= max) return text;
    if (max <= 1) return "…";
    const head = chars.slice(0, max - 1).join("");
    const boundary = head.search(/\s\S*$/);
    const cut = boundary > 0 && chars[max - 1] !== " " ? head.slice(0, boundary) : head;
    return `${cut.trimEnd()}…`;
}
