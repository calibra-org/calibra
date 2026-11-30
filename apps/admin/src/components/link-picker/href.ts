import { type LinkTarget, type LinkValue, linkKey, normalizeExternal, stableHref } from "@calibra/links";

/**
 * Pure helpers for turning a picked link into text the admin can store or show. No React, so the
 * rich-text editor and the tests can use them without mounting the picker.
 */

/**
 * The `href` to write into rich text for a picked link. Rich text stores a plain string and nothing
 * resolves it later, so entity links use their id-based route (`/category/12`, `/product/7`), which
 * the storefront redirects to the localized slug. A collection has no id route, so its resolved
 * `path` is used; an external link keeps its normalized address. `null` when nothing safe exists.
 */
export function richTextHref(link: LinkValue, target: LinkTarget | null): string | null {
    if (link.kind === "url") return normalizeExternal(link.href);
    return stableHref(link) ?? target?.path ?? null;
}

/** A locale-less shop path as people read it (Persian slugs decoded). */
export function readablePath(path: string | null | undefined): string | null {
    if (!path) return null;
    try {
        return decodeURI(path);
    } catch {
        return path;
    }
}

/**
 * The absolute address "open in a new tab" goes to: an external link as is, a shop path on the
 * storefront origin. `null` when there is no storefront origin to put a shop path on.
 */
export function previewUrl(link: LinkValue, path: string | null, storefrontOrigin: string): string | null {
    if (link.kind === "url") return normalizeExternal(link.href);
    if (!path || !storefrontOrigin) return null;
    return `${storefrontOrigin.replace(/\/+$/, "")}${path}`;
}

/** Gives a bare `example.com/x` a scheme so {@link normalizeExternal} can read it. */
export function withHttps(raw: string): string {
    const value = raw.trim();
    if (value === "" || /^[a-z][a-z0-9+.-]*:/i.test(value)) return value;
    return `https://${value}`;
}

/** The hosts that are this shop, from the storefront origin the admin was built with. */
export function storefrontHosts(origin: string): string[] {
    try {
        return origin ? [new URL(origin).host] : [];
    } catch {
        return [];
    }
}

/** Whether two values open the same target (`null` matches nothing). */
export function isCurrent(value: LinkValue | null, link: LinkValue | null): boolean {
    return value !== null && link !== null && linkKey(value) === linkKey(link);
}
