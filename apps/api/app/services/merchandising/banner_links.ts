import { coerceLink, type LinkRef, type LinkValue, linkRef, resolveHref } from "@calibra/links";

import type Banner from "#models/banner";
import { currentTemplate, linkEntities } from "#services/links/link_service";

/**
 * Legacy banner links. A banner row keeps its structured link in `banners.link` (filled from the old
 * `link_url` by the `structured_links` migration); `link_url` stays as the raw fallback for rows
 * written before it. The storefront gets the URL resolved for its locale and template, so a renamed
 * category never breaks a banner and a deleted one simply drops the link.
 */

/** A banner's link: the structured column, else its raw `link_url` read into one; unusable → `null`. */
export function bannerLink(banner: Pick<Banner, "link" | "linkUrl">): LinkValue | null {
    const structured = coerceLink(banner.link ?? null);
    if (structured.ok && structured.link) return structured.link;
    const legacy = coerceLink(banner.linkUrl ?? null);
    return legacy.ok ? legacy.link : null;
}

/** The href each banner opens in `locale` (`null` = no link), in the order of `banners`. */
export async function bannerHrefs(banners: readonly Banner[], locale: string): Promise<(string | null)[]> {
    const links = banners.map(bannerLink);
    const refs = links.map((link) => (link ? linkRef(link) : null)).filter((ref): ref is LinkRef => ref !== null);
    const [entities, template] = await Promise.all([linkEntities(refs, locale), currentTemplate()]);
    return links.map((link) => resolveHref(link, { template, entities }));
}
