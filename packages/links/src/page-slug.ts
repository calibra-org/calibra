/**
 * Shop page slugs (`/pages/{slug}`): one normalization every surface shares, so the API (the
 * VineJS rule), the admin (live form feedback) and the storefront (the proxy's exact-match
 * resolution) agree on what a slug is. A slug is stored **decoded and normalized**; it is encoded
 * exactly once, when a URL is built ({@link pageSlugPath}).
 *
 * A slug is ASCII `a-z0-9` plus Persian letters (an explicit code point list, never
 * `\p{Script=Arabic}`, which would admit the Arabic letter mark, format characters and
 * presentation forms), joined by single `-`.
 */

/** The path segment every shop page lives under. */
export const PAGES_SEGMENT = "pages";

/** The longest slug, in characters. */
export const PAGE_SLUG_MAX = 80;

/**
 * Slugs no page may take. The `/pages/` prefix already keeps pages clear of system routes, so the
 * list stays this small: two words the admin uses as paths. (The storefront's build-time shell
 * placeholder needs no entry: it can never be a normalized slug, and the page route only takes ids.)
 */
export const RESERVED_PAGE_SLUGS: readonly string[] = ["new", "index"];

/** A page id as it appears in a URL (`/pages/{id}`): a positive integer without leading zeros. */
export const PAGE_ID_PATTERN = /^[1-9]\d{0,17}$/;

/**
 * Persian letters a slug keeps: hamza … ghain, feh … yeh (U+0643 and U+064A stay in the class for
 * input but never survive the folding step), peh, tcheh, jeh, keheh, gaf, Farsi yeh and heh with
 * yeh above.
 */
const PERSIAN_LETTERS = "\\u0621-\\u063A\\u0641-\\u064A\\u067E\\u0686\\u0698\\u06A9\\u06AF\\u06CC\\u06C0";

/** One character a slug may hold (besides the `-` separator). */
const SLUG_CHAR = new RegExp(`[a-z0-9${PERSIAN_LETTERS}]`);

/** A letter (Latin or Persian): an all-digit slug would shadow the stable `/pages/{id}` URL. */
const SLUG_LETTER = new RegExp(`[a-z${PERSIAN_LETTERS}]`);

/** Harakat, superscript alef and tatweel: dropped (Persian is written with and without them). */
const DROPPED = /[ً-ٰٟـ]/g;

/** Persian (U+06F0–06F9) and Arabic-Indic (U+0660–0669) digits → ASCII. */
function asciiDigits(value: string): string {
    return value.replace(/[۰-۹٠-٩]/g, (char) => {
        const code = char.charCodeAt(0);
        return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
    });
}

/** Cuts `value` to `max` characters, at a `-` boundary when one exists, without a trailing `-`. */
function truncate(value: string, max: number): string {
    const chars = Array.from(value);
    if (chars.length <= max) return value;
    const head = chars.slice(0, max).join("");
    const next = chars[max];
    if (next === "-") return head.replace(/-+$/, "");
    const cut = head.lastIndexOf("-");
    return (cut > 0 ? head.slice(0, cut) : head).replace(/-+$/, "");
}

/**
 * The canonical slug of anything a merchant typed or a title:
 *
 * 1. NFKC (folds Arabic presentation forms and full-width Latin), Arabic yeh / kaf → the Persian
 *    letters, harakat and tatweel dropped;
 * 2. Persian and Arabic-Indic digits → ASCII;
 * 3. Latin lower case;
 * 4. ZWNJ, whitespace and every other character outside the slug class (the Arabic letter mark,
 *    U+0600–0605, bidi controls, punctuation) → `-`, runs collapsed, edges trimmed;
 * 5. at most {@link PAGE_SLUG_MAX} characters, cut at a `-` when possible.
 *
 * May return `""` (nothing usable was typed).
 */
export function normalizePageSlug(input: string): string {
    const folded = asciiDigits(input.normalize("NFKC").replace(/ي/g, "ی").replace(/ك/g, "ک").replace(DROPPED, "")).toLowerCase();
    let out = "";
    for (const char of folded) out += SLUG_CHAR.test(char) ? char : "-";
    const joined = out.replace(/-+/g, "-").replace(/^-|-$/g, "");
    return truncate(joined, PAGE_SLUG_MAX);
}

/** Why a slug is refused (`null` when it is valid). */
export function pageSlugProblem(slug: string): "invalid" | "reserved" | null {
    if (typeof slug !== "string" || slug.length === 0) return "invalid";
    if (slug !== normalizePageSlug(slug)) return "invalid";
    if (Array.from(slug).length > PAGE_SLUG_MAX) return "invalid";
    if (!SLUG_LETTER.test(slug)) return "invalid";
    if (RESERVED_PAGE_SLUGS.includes(slug)) return "reserved";
    return null;
}

/**
 * Whether `slug` is a valid stored slug: already normalized, 1–80 characters, at least one letter
 * (all-digit paths are the stable id URLs), not reserved.
 */
export function isValidPageSlug(slug: string): boolean {
    return pageSlugProblem(slug) === null;
}

/**
 * `base` when it is free, else `base-2`, `base-3`, … — the base cut first so the result stays
 * within {@link PAGE_SLUG_MAX}. `taken` is a set of slugs or a predicate.
 */
export function nextFreeSlug(base: string, taken: ReadonlySet<string> | ((slug: string) => boolean)): string {
    const isTaken = typeof taken === "function" ? taken : (slug: string) => taken.has(slug);
    const root = normalizePageSlug(base);
    if (root && !isTaken(root) && isValidPageSlug(root)) return root;
    for (let n = 2; n < 10_000; n += 1) {
        const suffix = `-${n}`;
        const head = truncate(root, PAGE_SLUG_MAX - suffix.length);
        const candidate = `${head || "page"}${suffix}`;
        if (!isTaken(candidate)) return candidate;
    }
    return `page-${Date.now()}`;
}

/** The locale-less storefront path of a page slug, encoded once per segment (`/pages/%D8%AF…`). */
export function pageSlugPath(slug: string): string {
    return `/${PAGES_SEGMENT}/${encodeURIComponent(slug)}`;
}
