import { pageDefinitionOf, siteZoneOf, type TemplateManifest } from "./manifest";
import type { DesignDocument, PageComposition, SectionInstance } from "./types";

/**
 * Scopes: a section lives either in one page's composition (`pages.<page>`) or in the site-wide
 * composition (`site`, rendered on every page: the footer). The editor always works "on a page";
 * a page shows the site zones it lists with `site: true`, so every reader that wants "what this page
 * shows" goes through {@link pageView}, and every writer through {@link writeZone}.
 */

const EMPTY: PageComposition = { zones: {}, settings: {} };

/**
 * Memo of merged views, keyed by the page composition and then the site composition (both
 * immutable: a command returns new objects for what it changed), so selectors that read a view
 * twice get the same object and stay stable.
 */
const views = new WeakMap<PageComposition, WeakMap<PageComposition, PageComposition>>();

/**
 * What a page shows: its own zones plus the site-wide zones (the site's win on a clash, which the
 * manifest tests forbid). Stable for the same inputs. Page settings are the page's own.
 */
export function pageView(doc: DesignDocument, page: string): PageComposition | undefined {
    const own = Object.hasOwn(doc.pages, page) ? doc.pages[page] : undefined;
    if (!own) return undefined;
    const site = doc.site ?? EMPTY;
    if (Object.keys(site.zones).length === 0) return own;
    let bySite = views.get(own);
    if (!bySite) {
        bySite = new WeakMap();
        views.set(own, bySite);
    }
    let view = bySite.get(site);
    if (!view) {
        view = { ...own, zones: { ...own.zones, ...site.zones } };
        bySite.set(site, view);
    }
    return view;
}

/** The sections a page shows in `zone` (its own zone, or the site zone it lists). */
export function zoneSections(doc: DesignDocument, page: string, zone: string): SectionInstance[] {
    return pageView(doc, page)?.zones[zone] ?? [];
}

/** Whether `zone`, as shown on `page`, is a site-wide zone. */
export function isSiteZone(manifest: TemplateManifest, page: string, zone: string): boolean {
    const definition = pageDefinitionOf(manifest, page)?.zones.find((z) => z.key === zone);
    return definition?.site === true && siteZoneOf(manifest, zone) !== undefined;
}

/** The composition that owns `zone` on `page`: the site's, or the page's own. */
export function scopeComposition(
    doc: DesignDocument,
    manifest: TemplateManifest,
    page: string,
    zone: string,
): PageComposition | undefined {
    if (isSiteZone(manifest, page, zone)) return doc.site;
    return Object.hasOwn(doc.pages, page) ? doc.pages[page] : undefined;
}

/** Replaces one zone's list, in the scope that owns it. */
export function writeZone(
    doc: DesignDocument,
    manifest: TemplateManifest,
    page: string,
    zone: string,
    list: SectionInstance[],
): DesignDocument {
    if (isSiteZone(manifest, page, zone)) {
        return { ...doc, site: { ...doc.site, zones: { ...doc.site.zones, [zone]: list } } };
    }
    const composition = doc.pages[page]!;
    return { ...doc, pages: { ...doc.pages, [page]: { ...composition, zones: { ...composition.zones, [zone]: list } } } };
}

/**
 * Maps an issue path to the page-relative location the editor shows: `site.zones.<zone>.<i>…` and
 * `pages.<page>.zones.<zone>.<i>…` both become `{ zone, index, rest }` (the site's on every page).
 * `null` for paths that name no section.
 */
export function sectionPathOf(
    path: readonly (string | number)[],
    page: string,
): { zone: string; index: number; rest: (string | number)[] } | null {
    if (path[0] === "site" && path[1] === "zones" && typeof path[2] === "string" && typeof path[3] === "number") {
        return { zone: path[2], index: path[3], rest: path.slice(4) };
    }
    if (
        path[0] === "pages" &&
        path[1] === page &&
        path[2] === "zones" &&
        typeof path[3] === "string" &&
        typeof path[4] === "number"
    ) {
        return { zone: path[3], index: path[4], rest: path.slice(5) };
    }
    return null;
}
