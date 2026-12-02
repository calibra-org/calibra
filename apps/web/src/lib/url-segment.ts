/**
 * A slug as one URL path segment, for links the storefront renders. Letters, marks and digits of any
 * script (and the ZWNJ / ZWJ joiners Persian slugs carry) stay as they are; everything else is
 * percent-encoded exactly as `encodeURIComponent` would (`/`, `?`, `#`, `%`, spaces, quotes,
 * controls, bidi marks).
 *
 * Why: a Persian letter percent-encoded is 6 bytes (`%DA%AF`) against 2 in UTF-8, and a card-heavy
 * page repeats long slugs in both its HTML and its flight payload, so encoded hrefs were 70 KB of the
 * home page's 800 KB (docs/performance-round-2.md, B3). Browsers send the same percent-encoded UTF-8
 * either way (an `href` is encoded when it is followed), so the request, the proxy and the route
 * see exactly what they saw before.
 */
export function pathSegment(value: string): string {
    let out = "";
    for (const ch of value) out += KEEP.test(ch) ? ch : encodeURIComponent(ch);
    return out;
}

/** Non-ASCII letters, marks and digits, plus ZWNJ / ZWJ; ASCII keeps `encodeURIComponent`'s own rules. */
const KEEP = /^(?:[\p{L}\p{M}\p{N}‌‍])$/u;
