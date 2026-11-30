import { type LinkValue, linkKey, linkRef, refKey } from "./model";
import type { LinkTarget } from "./rank";
import { readLink } from "./read";
import { kindsOfGroup } from "./registry";
import type { LinkSearchParams } from "./search";

/**
 * Client helpers both pickers share: the query strings of the two API endpoints, and the
 * "recently used" list kept in the browser.
 */

/** The search endpoint's query string for `params` (`q=…&kinds=product,category&parent=12`). */
export function searchQueryString(params: LinkSearchParams): string {
    const query = new URLSearchParams();
    const q = params.q.trim();
    if (q) query.set("q", q.slice(0, 100));
    if (params.group !== "all") query.set("kinds", kindsOfGroup(params.group).join(","));
    if (!q && params.parent !== null) query.set("parent", String(params.parent));
    return query.toString();
}

/** Most references one resolve call takes. */
export const MAX_RESOLVE_REFS = 50;

/** The resolve endpoint's query string for the entity links among `links` (`refs=category:12,product:7`). */
export function resolveQueryString(links: readonly LinkValue[], paths: readonly string[] = []): string {
    const refs = [
        ...new Set(
            links
                .map(linkRef)
                .filter((ref) => ref !== null)
                .map((ref) => refKey(ref.kind, ref.id)),
        ),
    ].slice(0, MAX_RESOLVE_REFS);
    const query = new URLSearchParams();
    if (refs.length) query.set("refs", refs.join(","));
    for (const path of paths.slice(0, 10)) query.append("path", path);
    return query.toString();
}

/** How many recently used links the picker remembers. */
export const MAX_RECENTS = 8;

/** Puts `target` first in `list` (deduped on its target key), capped at {@link MAX_RECENTS}. */
export function pushRecent(list: readonly LinkTarget[], target: LinkTarget): LinkTarget[] {
    const key = linkKey(target.link);
    return [target, ...list.filter((entry) => linkKey(entry.link) !== key)].slice(0, MAX_RECENTS);
}

interface StorageLike {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

/** Reads recents from storage; anything unreadable (private mode, old shape, tampering) is dropped. */
export function readRecents(storage: StorageLike | null | undefined, key: string): LinkTarget[] {
    try {
        const raw = storage?.getItem(key);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        const out: LinkTarget[] = [];
        for (const entry of parsed.slice(0, MAX_RECENTS)) {
            if (!entry || typeof entry !== "object") continue;
            const candidate = entry as Partial<LinkTarget>;
            const link = readLink(candidate.link);
            if (!link || typeof candidate.label !== "string") continue;
            out.push({
                key: linkKey(link),
                kind: link.kind,
                link,
                label: candidate.label.slice(0, 200),
                secondary: typeof candidate.secondary === "string" ? candidate.secondary.slice(0, 200) : null,
                path: typeof candidate.path === "string" ? candidate.path.slice(0, 500) : null,
                thumbnail:
                    typeof candidate.thumbnail === "string" && /^https?:\/\//.test(candidate.thumbnail)
                        ? candidate.thumbnail
                        : null,
                published: candidate.published !== false,
            });
        }
        return out;
    } catch {
        return [];
    }
}

/** Writes recents; storage failures are ignored (recents are a convenience). */
export function writeRecents(storage: StorageLike | null | undefined, key: string, list: readonly LinkTarget[]): void {
    try {
        storage?.setItem(key, JSON.stringify(list.slice(0, MAX_RECENTS)));
    } catch {
        /** Quota or privacy mode: nothing to do. */
    }
}
