import { coerceLink, resolveHref } from "@calibra/links";

import type { ResolvedRefs } from "#/composer/runtime/types";

/**
 * A section's stored link as the URL a shopper opens on the bazaar template: the target's current
 * localized slug from the design's resolved references (`refs.links`), so a renamed category never
 * breaks a banner. A legacy string link is read into a structured one first. `null` (no link) when
 * the target is missing or unpublished, or the value is unusable.
 */
export function sectionHref(raw: unknown, refs: ResolvedRefs): string | null {
    const result = coerceLink(raw);
    if (!result.ok) return null;
    return resolveHref(result.link, { template: "bazaar", entities: refs.links ?? {} });
}
