import { persianToLatin } from "@raayti/shared/persian-to-latin";

/**
 * Hand-rolled slug-ifier shared by every catalog taxonomy inspector (categories, tags, brands,
 * and attribute terms). Latin and Persian text go through `String#normalize` to fold
 * diacritics, then anything that isn't a letter / digit / dash becomes a dash, with run
 * collapsing and trim. We deliberately do not transliterate Persian to Latin — taxonomies often
 * live under Persian slugs in storefront URLs and that's the operator's preference, not ours.
 * The Persian-script range `[؀-ۿ]` is kept verbatim.
 */
export function slugify(value: string): string {
    return value
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .trim()
        .toLowerCase()
        .replace(/[\s_]+/g, "-")
        .replace(/[^a-z0-9؀-ۿ-]/g, "")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "");
}

/** The API's limit on an attribute `code` (`attribute_validator.ts`). */
const ATTRIBUTE_CODE_MAX = 100;

/** Lowercase Latin letters, digits and single dashes, nothing else; a leading dash goes, a trailing one stays. */
function toCodeCharacters(value: string): string {
    return persianToLatin(value)
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[\s_-]+/g, "-")
        .replace(/[^a-z0-9-]/g, "")
        .replace(/-+/g, "-")
        .replace(/^-/, "")
        .slice(0, ATTRIBUTE_CODE_MAX);
}

/**
 * An attribute `code` as it is being typed. Persian letters turn Latin on the spot, and a trailing
 * dash survives so "screen-size" can be typed; {@link finishAttributeCode} drops it on save.
 */
export function typeAttributeCode(value: string): string {
    return toCodeCharacters(value.trimStart());
}

/** The code to send: what was typed, without a dash left at its end. */
export function finishAttributeCode(code: string): string {
    return code.replace(/-+$/, "");
}

/**
 * Derives an attribute `code` from its name. The API takes `/^(?!pa_)[a-z0-9][a-z0-9-]*$/` only, so a
 * Persian name is spelled in Latin letters («جنس پارچه» → `jens-parche`), and a code another attribute
 * holds gets a number (`rang-2`). Returns "" when the name has no letter or digit to derive from.
 */
export function deriveAttributeCode(name: string, usedCodes: ReadonlySet<string>): string {
    const base = finishAttributeCode(toCodeCharacters(name.trim()));
    if (base === "" || !usedCodes.has(base)) return base;
    for (let n = 2; ; n += 1) {
        const suffix = `-${n}`;
        const candidate = `${finishAttributeCode(base.slice(0, ATTRIBUTE_CODE_MAX - suffix.length))}${suffix}`;
        if (!usedCodes.has(candidate)) return candidate;
    }
}
