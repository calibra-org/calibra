import { foldSearchText } from "@raayti/links";
import { toEnglishDigits } from "@raayti/shared/digits";
import { normalizeIranianMobile } from "@raayti/shared/phone";
import { z } from "zod";

/**
 * Persian text, search folding and untrusted shopper text (`docs/mcp.md` §6.3, §6.10).
 */

/** The cap on one untrusted text value. */
export const UNTRUSTED_MAX_CHARS = 2_000;

const ZWNJ = 0x200c;
const ZWJ = 0x200d;

/**
 * Whether `codePoint` is stripped from untrusted text: bidi embeddings and overrides (U+202A–U+202E),
 * isolates (U+2066–U+2069), LRM / RLM / ALM, tag characters (U+E0000–U+E007F) and every other format
 * (`Cf`) character, except ZWNJ and ZWJ, which Persian needs.
 */
function stripped(char: string): boolean {
    const codePoint = char.codePointAt(0)!;
    if (codePoint === ZWNJ || codePoint === ZWJ) return false;
    if (codePoint >= 0xe0000 && codePoint <= 0xe007f) return true;
    return /\p{Cf}/u.test(char);
}

/** Sanitise shopper text: strip format characters, collapse whitespace, cap at 2,000 chars with `…`. */
export function sanitizeText(value: string, max = UNTRUSTED_MAX_CHARS): string {
    let out = "";
    for (const char of value) {
        if (!stripped(char)) out += char;
    }
    out = out.replace(/\s+/gu, " ").trim();
    const chars = [...out];
    return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : out;
}

export const untrustedOutput = z.object({
    untrusted: z.object({ source: z.string(), text: z.string() }),
});
export type Untrusted = z.infer<typeof untrustedOutput>;

/** Shopper text as `structuredContent` carries it: `{ untrusted: { source, text } }`, sanitised. */
export function untrusted(source: string, text: string): Untrusted {
    return { untrusted: { source, text: sanitizeText(text) } };
}

/**
 * A free-text line the shopper typed into an address (street, unit, city, company…), wrapped as
 * untrusted (§6.10) whatever `include_text` says, since an address is the point of the read; `null`
 * when blank.
 */
export function untrustedLine(source: string, value: string | null): Untrusted | null {
    if (value === null) return null;
    const wrapped = untrusted(source, value);
    return wrapped.untrusted.text === "" ? null : wrapped;
}

/** {@link untrustedLine}'s output schema. */
export const untrustedLineOutput = untrustedOutput.nullable();

/** The text-block form: `<untrusted source="…">…</untrusted>`, with `<` and `>` escaped inside. */
export function untrustedBlock(value: Untrusted): string {
    const body = value.untrusted.text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const source = value.untrusted.source.replace(/[^A-Za-z0-9_.-]/g, "");
    return `<untrusted source="${source}">${body}</untrusted>`;
}

/** Fold Persian / Arabic spelling variants, digits and spacing for comparisons (`@raayti/links`). */
export function fold(value: string): string {
    return foldSearchText(value);
}

/** A mobile number in any digits or prefix (`0912…`, `+98912…`, `98912…`) → `09…`, or `null`. */
export function normalizeMobile(value: string): string | null {
    return normalizeIranianMobile(value);
}

/** The query's digits as an ASCII integer string when it is only digits (and `#`), else `null`. */
export function numericQuery(value: string): string | null {
    const ascii = toEnglishDigits(value).replace(/[\s#]/g, "");
    return /^\d{1,18}$/.test(ascii) ? ascii.replace(/^0+(?=\d)/, "") : null;
}

/** Cut `value` to `max` characters with `…`. */
export function clip(value: string, max: number): string {
    const chars = [...value];
    return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : value;
}
