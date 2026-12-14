import { POST_ID_PATTERN } from "@raayti/links";

/**
 * The blog routes' params. The proxy only rewrites what the signed posts index lists, so a route sees
 * a live post's id or a page number in range; these refuse anything else (the build placeholder
 * `__shell__`, a hand-typed internal path) so the route renders its 404 without reading the API.
 */

/** A post id from the `[id]` segment, or `null`. */
export function postIdParam(raw: string): number | null {
    return POST_ID_PATTERN.test(raw) ? Number(raw) : null;
}

/** A category's or tag's id from an archive's `[id]` segment, or `null` (same shape as a post id). */
export function archiveIdParam(raw: string): number | null {
    return postIdParam(raw);
}

/** A list page number from the `[page]` segment: 2 or more, canonical digits (page 1 is the archive itself), or `null`. */
export function blogPageParam(raw: string): number | null {
    if (!/^[1-9]\d{0,5}$/.test(raw)) return null;
    const page = Number(raw);
    return page >= 2 ? page : null;
}
