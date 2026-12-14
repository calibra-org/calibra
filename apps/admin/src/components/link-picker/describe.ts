import { LINK_KINDS, type LinkKind, type LinkTarget, type LinkValue, linkKey, stableHref } from "@raayti/links";

import {
    BadgeCheck,
    ExternalLink,
    FileText,
    Folder,
    FolderTree,
    Layers,
    Link2,
    type LucideIcon,
    Newspaper,
    Package,
    Percent,
    Search,
    Tag,
} from "#/icons";

import { readablePath } from "./href";

/**
 * Kind icons and the text a link shows when the API has nothing to add: pages, deals, searches,
 * external and raw addresses are described in the browser; entity links are resolved by the API.
 */

/** The registry's lucide names (`LINK_KINDS[kind].icon`) → the proxy's components. Unknown names get the link glyph. */
const ICONS: Record<string, LucideIcon> = {
    package: Package,
    "folder-tree": FolderTree,
    "badge-check": BadgeCheck,
    tag: Tag,
    /** `layout-list` is not in the admin icon registry; `Layers` reads as "a set of products" too. */
    "layout-list": Layers,
    percent: Percent,
    "file-text": FileText,
    newspaper: Newspaper,
    folder: Folder,
    search: Search,
    "external-link": ExternalLink,
    link: Link2,
};

export function kindIcon(kind: LinkKind): LucideIcon {
    return ICONS[LINK_KINDS[kind]?.icon ?? "link"] ?? Link2;
}

/** The `LinkPicker` message catalogue, as the subset {@link describeLink} needs. */
export type DescribeTranslate = (key: string, values?: Record<string, string | number>) => string;

/** A target for a link the browser can describe on its own; `null` for entity links (ask the API). */
export function describeLink(link: LinkValue, t: DescribeTranslate): LinkTarget | null {
    const path = stableHref(link);
    const base = { key: linkKey(link), kind: link.kind, link, path, thumbnail: null, published: true };
    switch (link.kind) {
        case "page":
            return { ...base, label: t(`pages.${link.key}`), secondary: null };
        case "deals":
            return { ...base, label: t("deals"), secondary: null };
        case "search":
            return { ...base, label: link.query ? t("searchLink", { query: link.query }) : t("kinds.search"), secondary: null };
        case "url": {
            let label = link.href;
            try {
                const url = new URL(link.href);
                label = `${url.host}${url.pathname === "/" ? "" : url.pathname}`;
            } catch {
                /** Keep the raw href. */
            }
            return { ...base, label, path: null, secondary: link.href };
        }
        case "path":
            return { ...base, label: readablePath(link.href) ?? link.href, secondary: t("kinds.path") };
        default:
            return null;
    }
}
