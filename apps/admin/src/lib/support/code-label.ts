import { codeLanguageName } from "@raayti/composer/post";

/**
 * The label over a support code block: the language's display name when the post editor knows it
 * (`json` → «JSON»), else the fence's own word, else `null` (no header, just the copy button).
 * The thread and the ticket editor both use it, so a block reads the same in both.
 */
export function codeLabel(lang: string | null | undefined): string | null {
    if (!lang || lang === "plaintext" || lang === "text") return null;
    return codeLanguageName(lang) ?? lang;
}
