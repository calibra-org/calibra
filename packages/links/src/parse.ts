import { isInsecureHref, normalizeHref } from "./href";
import { LINK_VERSION, type EntityKind, type LinkValue } from "./model";
import { LINK_KIND_KEYS, LINK_KINDS, type ShopPath } from "./registry";

/** Locale prefixes a shop URL may carry (`/en/category/…`). */
const LOCALE_SEGMENTS = new Set(["fa", "en"]);

/** What a typed or pasted link turned into. */
export type ParsedLinkInput =
    | {
          type: "link";
          link: LinkValue;
          /** The input was an address on another site. */
          external: boolean;
          /** An external `http:` address (allowed, but the picker warns). */
          insecure: boolean;
      }
    | {
          /** A shop path naming a row by slug: ask the API which id it is. `link` works meanwhile. */
          type: "lookup";
          lookup: EntityKind;
          slug: string;
          link: LinkValue;
          external: false;
          insecure: false;
      }
    | { type: "invalid" };

export interface ParseOptions {
    /** Hosts that are this shop (`aurora.example.ir`, a custom domain): their URLs become shop links. */
    shopHosts?: readonly string[];
}

/** `example.com/x` and `www.example.com` are addresses too; give them a scheme. */
function withScheme(value: string): string {
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("/")) return value;
    if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#].*)?$/i.test(value)) return `https://${value}`;
    return value;
}

function safeDecode(segment: string): string {
    try {
        return decodeURIComponent(segment);
    } catch {
        return segment;
    }
}

/** Splits an internal path (`/en/category/x?sort=new`) into segments without the locale + params. */
export function splitShopPath(path: string): ShopPath {
    const url = new URL(path, "http://shop.invalid");
    const segments = url.pathname
        .split("/")
        .filter((segment) => segment.length > 0)
        .map(safeDecode);
    if (segments.length > 0 && LOCALE_SEGMENTS.has(segments[0]!)) segments.shift();
    return { segments, params: url.searchParams };
}

/** Matches a shop path against the registry's `fromPath` recognizers; a raw `path` link otherwise. */
function fromShopPath(path: string): ParsedLinkInput {
    const shopPath = splitShopPath(path);
    const fallback: LinkValue = { v: LINK_VERSION, kind: "path", href: path };
    for (const kind of LINK_KIND_KEYS) {
        const match = LINK_KINDS[kind].fromPath?.(shopPath);
        if (!match) continue;
        if ("lookup" in match) {
            return { type: "lookup", lookup: match.lookup, slug: match.slug, link: fallback, external: false, insecure: false };
        }
        return { type: "link", link: { v: LINK_VERSION, ...match } as LinkValue, external: false, insecure: false };
    }
    return { type: "link", link: fallback, external: false, insecure: false };
}

function hostOf(host: string): string {
    return host.trim().toLowerCase().replace(/:\d+$/, "");
}

/**
 * Turns what a merchant typed or pasted into a link: a shop path or one of the shop's own URLs
 * becomes the matching structured link (`/category/253` → category 253, `/deals` → deals,
 * `/search?q=…` → a search), a slug path asks for a lookup, another site's address becomes an
 * external link, and anything unsafe (`javascript:`, `//host`, controls) is `invalid`.
 */
export function parseLinkInput(raw: string, options: ParseOptions = {}): ParsedLinkInput {
    const href = normalizeHref(withScheme(raw.trim()));
    if (href === null) return { type: "invalid" };
    if (href.startsWith("/")) return fromShopPath(href);
    const url = new URL(href);
    const shopHosts = new Set((options.shopHosts ?? []).map(hostOf));
    if (shopHosts.has(hostOf(url.host))) {
        const path = normalizeHref(`${url.pathname}${url.search}`);
        if (path !== null && path.startsWith("/")) return fromShopPath(path);
    }
    return { type: "link", link: { v: LINK_VERSION, kind: "url", href }, external: true, insecure: isInsecureHref(href) };
}

/** Whether a typed query looks like an address or a path (the picker then offers it as a link). */
export function looksLikeLink(raw: string): boolean {
    const value = raw.trim();
    if (value.length < 2 || /\s/.test(value)) return false;
    if (value.startsWith("/")) return true;
    if (/^https?:\/\//i.test(value)) return true;
    return /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}([:/?#].*)?$/i.test(value);
}
