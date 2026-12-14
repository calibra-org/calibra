"use client";

import { LINK_KINDS, type LinkKind, type LinkTarget, type LinkValue, linkKey, resolveHref } from "@raayti/links";
import {
    BadgeCheck,
    ExternalLink,
    FileText,
    Folder,
    FolderTree,
    LayoutList,
    Link2,
    type LucideIcon,
    Newspaper,
    Package,
    Percent,
    Search,
    Tag,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { createElement } from "react";

/**
 * Kind icons and the text a link shows when the API has nothing to add (pages, deals, searches,
 * external and raw addresses are described in the browser).
 */

/** The registry's lucide names (`LINK_KINDS[kind].icon`) → components. An unknown name gets the link glyph. */
const ICONS: Record<string, LucideIcon> = {
    package: Package,
    "folder-tree": FolderTree,
    "badge-check": BadgeCheck,
    tag: Tag,
    "layout-list": LayoutList,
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

/** A kind's glyph (decorative: the row or chip names the kind in text). */
export function KindIcon({ kind, className }: { kind: LinkKind; className?: string }) {
    return createElement(kindIcon(kind), { "aria-hidden": true, className });
}

/** A locale-less shop path as people read it (Persian slugs decoded). */
export function readablePath(path: string | null): string | null {
    if (!path) return null;
    try {
        return decodeURI(path);
    } catch {
        return path;
    }
}

type Translate = ReturnType<typeof useTranslations<"composer.links">>;

/** A target for a link the browser can describe on its own (`null` for entity links: ask the API). */
export function describeLink(link: LinkValue, t: Translate): LinkTarget | null {
    const path = resolveHref(link, { template: "bazaar", entities: {} });
    const base = { key: linkKey(link), kind: link.kind, link, path, thumbnail: null, published: true };
    switch (link.kind) {
        case "page":
            return { ...base, label: t(`pages.${link.key}`), secondary: path };
        case "deals":
            return { ...base, label: t("deals"), secondary: path };
        case "search":
            return { ...base, label: link.query ? t("searchLink", { query: link.query }) : t("kinds.search"), secondary: path };
        case "url": {
            let label = link.href;
            try {
                const url = new URL(link.href);
                label = `${url.host}${url.pathname === "/" ? "" : url.pathname}`;
            } catch {
                /** Keep the raw href. */
            }
            return { ...base, label, secondary: t("kinds.url") };
        }
        case "path":
            return { ...base, label: readablePath(link.href) ?? link.href, secondary: t("kinds.path") };
        default:
            return null;
    }
}
