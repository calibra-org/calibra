import {
    type ContentPageMeta,
    type DesignDocument,
    type Hint,
    type LocalizedText,
    publishIssues,
    type TemplateManifest,
} from "@raayti/composer";
import { coerceLink, normalizePageSlug, PAGES_SEGMENT } from "@raayti/links";

import { pageDocument, type PageTarget, splitView } from "../state/page-target";
import type { PageSummary } from "../state/store";

import { publishLocales } from "./publish-model";

/**
 * The content-page hints the editor adds to the package's rules (docs/pages.md §4.5, §5.4), pure:
 *
 * - `placeholder_left`: a `⟦…⟧` blank in a language the page has a title in (publishing is refused
 *   until it is filled), on the field that holds it;
 * - `path_link_to_page` (footer): a link typed as a shop path (`/about`, `/pages/about`) that names
 *   one of the merchant's pages: linking the page itself survives a rename;
 * - `legal_page_not_linked` (footer): a published legal or contact page no footer link points at.
 */

/** The slugs of the presets whose pages a shop should link from its footer (legal texts and contact). */
export const FOOTER_WORTHY_SLUGS = new Set(["terms", "privacy", "returns", "shipping", "contact"]);

export interface ExtraHint {
    sectionId: string;
    hint: Hint;
}

/** The meta the package's content page rules read (`runHints(…, { contentPage })`). */
export function contentPageMeta(target: PageTarget): ContentPageMeta {
    const description = (locale: "fa" | "en") => target.meta.seo[locale]?.description ?? "";
    /** Stored English is out of sight while the shop does not serve it: no advice about it either. */
    const english = publishLocales(target.meta.title).includes("en");
    const seoDescription: LocalizedText = { fa: description("fa"), ...(english ? { en: description("en") } : {}) };
    return {
        title: english ? target.meta.title : { fa: target.meta.title.fa },
        seoDescription,
        preset: target.meta.preset,
        displayStatus: target.meta.display_status,
    };
}

function placeholderHints(doc: DesignDocument, manifest: TemplateManifest, target: PageTarget): ExtraHint[] {
    const page = splitView(doc).page;
    if (!page) return [];
    const locales = publishLocales(target.meta.title);
    const out: ExtraHint[] = [];
    for (const issue of publishIssues(pageDocument(target.template, page), manifest, locales)) {
        if (issue.code !== "placeholder_left") continue;
        const [, , zone, index, settings, key] = issue.path;
        if (typeof zone !== "string" || typeof index !== "number" || settings !== "settings" || typeof key !== "string") continue;
        const section = page.zones[zone]?.[index];
        if (!section) continue;
        const locale = String(issue.params?.locale ?? "fa");
        out.push({
            sectionId: section.id,
            hint: {
                id: `placeholder_left:${key}:${locale}`,
                level: "warning",
                message: "composer.hints.placeholder_left",
                params: { locale },
                action: { kind: "open_field", field: key },
            },
        });
    }
    return out;
}

/** The slug a shop path names, when it is a page address (`/pages/x`, `/x`, `/en/pages/x`). */
export function pathSlug(href: string): string | null {
    const path = href.split(/[?#]/)[0] ?? "";
    const parts = path.split("/").filter(Boolean);
    const rest = parts[0] === "en" ? parts.slice(1) : parts;
    let raw: string | undefined;
    if (rest.length === 2 && rest[0] === PAGES_SEGMENT) raw = rest[1];
    else if (rest.length === 1) raw = rest[0];
    if (!raw) return null;
    try {
        return normalizePageSlug(decodeURIComponent(raw));
    } catch {
        return null;
    }
}

interface FooterLinkRef {
    sectionId: string;
    href: string | null;
    pageId: number | null;
}

function footerLinks(doc: DesignDocument): FooterLinkRef[] {
    const out: FooterLinkRef[] = [];
    for (const section of doc.site?.zones.footer ?? []) {
        if (section.type !== "bazaar.footer_links" || !Array.isArray(section.settings.columns)) continue;
        for (const column of section.settings.columns as { links?: unknown }[]) {
            for (const item of Array.isArray(column?.links) ? (column.links as { link?: unknown }[]) : []) {
                const coerced = coerceLink(item?.link);
                if (!coerced.ok || !coerced.link) continue;
                const link = coerced.link;
                out.push({
                    sectionId: section.id,
                    href: link.kind === "path" ? link.href : null,
                    pageId: link.kind === "shop_page" ? link.id : null,
                });
            }
        }
    }
    return out;
}

const titleOf = (page: PageSummary, locale: string) => (locale === "en" ? page.title.en || page.title.fa : page.title.fa);

function footerHints(doc: DesignDocument, pages: readonly PageSummary[], locale: string): ExtraHint[] {
    const links = footerLinks(doc);
    const footer = doc.site?.zones.footer?.find((section) => section.type === "bazaar.footer_links");
    const out: ExtraHint[] = [];
    const bySlug = new Map(pages.filter((page) => page.display_status !== "trashed").map((page) => [page.slug, page]));
    for (const link of links) {
        if (!link.href) continue;
        const slug = pathSlug(link.href);
        const page = slug ? bySlug.get(slug) : undefined;
        if (!page) continue;
        out.push({
            sectionId: link.sectionId,
            hint: {
                id: `path_link_to_page:${page.id}`,
                level: "tip",
                message: "composer.hints.path_link_to_page",
                params: { path: link.href, title: titleOf(page, locale) },
                action: { kind: "open_field", field: "columns" },
            },
        });
    }
    if (!footer) return out;
    const linked = new Set(links.flatMap((link) => (link.pageId === null ? [] : [link.pageId])));
    for (const page of pages) {
        if (page.display_status !== "published" || !FOOTER_WORTHY_SLUGS.has(page.slug) || linked.has(page.id)) continue;
        if (out.some((item) => item.hint.id === `path_link_to_page:${page.id}`)) continue;
        out.push({
            sectionId: footer.id,
            hint: {
                id: `legal_page_not_linked:${page.id}`,
                level: "tip",
                message: "composer.hints.legal_page_not_linked",
                params: { title: titleOf(page, locale) },
                action: { kind: "open_field", field: "columns" },
            },
        });
    }
    return out;
}

/** Every extra hint of the view: the open page's placeholders, then the footer's page-link advice. */
export function contentPageHints(input: {
    doc: DesignDocument;
    manifest: TemplateManifest;
    pageTarget: PageTarget | null;
    pages: readonly PageSummary[] | null;
    locale: string;
}): ExtraHint[] {
    return [
        ...(input.pageTarget ? placeholderHints(input.doc, input.manifest, input.pageTarget) : []),
        ...(input.pages ? footerHints(input.doc, input.pages, input.locale) : []),
    ];
}
