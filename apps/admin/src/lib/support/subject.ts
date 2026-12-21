/**
 * The subject a new ticket gets when the member does not write one (`docs/support.md` §2 step 13):
 * the first sentence of the description, cut at a word boundary with an ellipsis. It mirrors the
 * API's `deriveSubject` (`apps/api/app/services/support/ticket_rules.ts`), which applies when the
 * field is left out; the sheet only previews it so the member can edit it before sending. Pure.
 */

/** Where a sentence ends: Latin and Persian marks, the CJK full stop, or a line break. */
const SENTENCE_END = /[.!?؟。\n]/;

export function deriveSubject(body: string, max = 80): string {
    const text = body
        .replace(/^\s{0,3}```.*$/gm, "")
        .replace(/^\s{0,3}(?:>\s?)+/gm, "")
        .replace(/^\s{0,3}(?:[-*•]|[0-9۰-۹٠-٩]{1,3}[.)])\s+/gm, "")
        .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .trim();
    const first = (text.split(SENTENCE_END)[0] ?? "").replace(/\s+/g, " ").trim();
    const sentence = first.length > 0 ? first : text.replace(/\s+/g, " ").trim();
    const chars = [...sentence];
    if (chars.length <= max) return sentence;
    const cut = chars.slice(0, max - 1).join("");
    const space = cut.lastIndexOf(" ");
    return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
