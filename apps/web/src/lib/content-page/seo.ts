import { SHOP_LOCALES } from "@raayti/composer/locales";
import { pageSlugPath } from "@raayti/links";
import type { StorefrontSchemas } from "@raayti/sdk";

import { routes } from "#/lib/routes";
import { SALES_INVOICE_PATH } from "#/lib/sales-invoice/request";

type Schemas = StorefrontSchemas["schemas"];

/**
 * A content page's SEO, pure (docs/pages.md §7.2): metadata (title, description, self-canonical,
 * hreflang, `noindex`, Open Graph), the JSON-LD graph, the shop's `/sitemap.xml` and `/robots.txt`.
 * Both templates call these, so the two trees can never disagree on a URL.
 */

/** The page fields SEO reads (a `StorefrontPage` without its body). */
export type SeoPage = Pick<Schemas["StorefrontPage"], "slug" | "title" | "seo" | "noindex" | "has_en" | "published_at">;

/** What `generateMetadata` returns for a page (a subset of Next's `Metadata`, kept plain for tests). */
export interface PageMetadata {
    title: string | { absolute: string };
    description?: string;
    metadataBase?: URL;
    alternates?: { canonical: string; languages?: Record<string, string> };
    robots?: { index: false; follow: true };
    openGraph: { type: "website"; title: string; description?: string; url?: string; images?: { url: string }[] };
}

const DEFAULT_LOCALE = "fa";

/**
 * The hreflang alternates of a page: its address in every language the shop serves and it is written
 * in, the main one as `x-default`. `undefined` when the shop has a single language (nothing to choose).
 */
export function languageAlternates(
    path: (locale: string) => string,
    written: { has_en: boolean },
    locales: readonly string[] = SHOP_LOCALES,
): Record<string, string> | undefined {
    if (locales.length < 2) return undefined;
    const shown = locales.filter((locale) => locale !== "en" || written.has_en);
    return { ...Object.fromEntries(shown.map((locale) => [locale, path(locale)])), "x-default": path(locales[0]!) };
}

/** A sitemap row per language the shop serves and the page is written in. */
export function localizedRows(
    baseUrl: string,
    path: (locale: string) => string,
    written: { has_en: boolean },
    lastmod: string | null,
    locales: readonly string[] = SHOP_LOCALES,
): SitemapRow[] {
    return locales
        .filter((locale) => locale !== "en" || written.has_en)
        .map((locale) => ({ loc: absolute(baseUrl, path(locale)), lastmod }));
}

/** A locale-less `path` in `locale`: the default locale has no prefix (`/blog`, `/en/blog`). */
export function localizedPath(path: string, locale: string, defaultLocale: string = DEFAULT_LOCALE): string {
    return `${locale === defaultLocale ? "" : `/${locale}`}${path}`;
}

/** The visitor path of a page in a locale (`/pages/x`, `/en/pages/x`). */
export function pagePath(slug: string, locale: string): string {
    return localizedPath(pageSlugPath(slug), locale);
}

/**
 * The locale a page's or a post's CONTENT (or an archive's text) is shown in: English only when it
 * has English (else Persian).
 */
export function contentLocale(item: { has_en: boolean }, locale: string): "fa" | "en" {
    return locale === "en" && item.has_en ? "en" : "fa";
}

const text = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);

/** The page's title in a locale (English falls back to Persian). */
export function pageTitleIn(page: Pick<SeoPage, "title">, locale: string): string {
    return (locale === "en" ? text(page.title.en) : null) ?? text(page.title.fa) ?? "";
}

/**
 * The page's metadata. The layouts already wrap titles as `"%s | {shop}"`, so the plain page title
 * is returned (never a second suffix); the merchant's SEO title replaces the whole `<title>`
 * (`{ absolute }`). The canonical is the page itself in the locale its content is in, so an English
 * URL of a Persian-only page points search engines at the Persian one. Without the shop's origin
 * (`baseUrl`) the canonical and the alternates are left out rather than guessed.
 */
export function pageMetadata(input: {
    page: SeoPage;
    locale: string;
    /** The meta description when the merchant set none (`pageExcerpt`). */
    excerpt: string;
    baseUrl: string | null;
    /** The Open Graph image: the page's own (its `og_image` resolved through `refs.media`), else the shop logo. */
    image?: string | null;
    /** The languages the shop serves (default: `SHOP_LOCALES`). */
    locales?: readonly string[];
}): PageMetadata {
    const { page, locale } = input;
    const shown = contentLocale(page, locale);
    const seo = page.seo[shown];
    const plain = pageTitleIn(page, shown);
    const override = text(seo?.title);
    const description = text(seo?.description) ?? text(input.excerpt) ?? undefined;
    const image = input.image ?? null;
    const metadata: PageMetadata = {
        title: override ? { absolute: override } : plain,
        ...(description ? { description } : {}),
        openGraph: {
            type: "website",
            title: override ?? plain,
            ...(description ? { description } : {}),
            ...(image ? { images: [{ url: image }] } : {}),
        },
    };
    if (page.noindex) metadata.robots = { index: false, follow: true };
    if (input.baseUrl) {
        const languages = languageAlternates((locale) => pagePath(page.slug, locale), page, input.locales);
        const canonical = pagePath(page.slug, shown);
        metadata.metadataBase = new URL(input.baseUrl);
        metadata.alternates = { canonical, ...(languages ? { languages } : {}) };
        metadata.openGraph.url = canonical;
    }
    return metadata;
}

/** Absolute URL of a path on the shop's origin. */
export function absolute(baseUrl: string, path: string): string {
    return new URL(path, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`).toString();
}

/**
 * The page's JSON-LD: a `BreadcrumbList` (home › page) always, `FAQPage` when it answers questions,
 * and, when it shows contact details, the page itself with the shop's `Organization.contactPoint`:
 * typed by what the page is (`ContactPage` for the Contact preset, `AboutPage` for About, else
 * `WebPage`), so an About page with a contact block is not announced as a contact page. Rendered
 * only through `components/seo/json-ld.ts` (which escapes `<`).
 */
export function pageStructuredData(input: {
    page: SeoPage;
    locale: string;
    baseUrl: string | null;
    shopName: string;
    homeLabel: string;
    faq: { q: string; a: string }[];
    contact: { phones: string[]; email: string | null } | null;
    /** The preset the page was made from (`about`, `contact`…): picks the page's schema.org type. */
    preset?: string | null;
}): Record<string, unknown>[] {
    const { page, locale } = input;
    const shown = contentLocale(page, locale);
    const name = pageTitleIn(page, shown);
    const url = (path: string) => (input.baseUrl ? absolute(input.baseUrl, path) : path);
    const pageUrl = url(pagePath(page.slug, shown));
    const out: Record<string, unknown>[] = [
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
                { "@type": "ListItem", position: 1, name: input.homeLabel, item: url(shown === "fa" ? "/" : "/en") },
                { "@type": "ListItem", position: 2, name, item: pageUrl },
            ],
        },
    ];
    if (input.faq.length > 0) {
        out.push({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            inLanguage: shown,
            mainEntity: input.faq.map((entry) => ({
                "@type": "Question",
                name: entry.q,
                acceptedAnswer: { "@type": "Answer", text: entry.a },
            })),
        });
    }
    if (input.contact) {
        const points = [
            ...input.contact.phones.map((telephone) => ({ "@type": "ContactPoint", contactType: "customer service", telephone })),
            ...(input.contact.email
                ? [{ "@type": "ContactPoint", contactType: "customer service", email: input.contact.email }]
                : []),
        ];
        out.push({
            "@context": "https://schema.org",
            "@type": pageSchemaType(input.preset ?? null),
            name,
            url: pageUrl,
            inLanguage: shown,
            about: {
                "@type": "Organization",
                name: input.shopName,
                ...(input.baseUrl ? { url: absolute(input.baseUrl, "/") } : {}),
                ...(points.length > 0 ? { contactPoint: points } : {}),
            },
        });
    }
    return out;
}

/** The schema.org type of a page that shows contact details. */
export function pageSchemaType(preset: string | null): "ContactPage" | "AboutPage" | "WebPage" {
    if (preset === "contact") return "ContactPage";
    if (preset === "about") return "AboutPage";
    return "WebPage";
}

/** XML text escaping (the five predefined entities). */
export function xml(value: string): string {
    return value.replace(/[<>&'"]/g, (char) => `&${{ "<": "lt", ">": "gt", "&": "amp", "'": "apos", '"': "quot" }[char]};`);
}

/** The date part of an ISO instant (`lastmod`), or `null` when it is not a date. */
export function day(iso: string): string | null {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

/** One `<url>` of the sitemap: an absolute location and its last change (a date), if known. */
export interface SitemapRow {
    loc: string;
    lastmod: string | null;
}

/**
 * The shop's `/sitemap.xml`: the home page, then every live, indexable page, each in every
 * language the shop serves and the page is written in, absolute on the shop's origin, then
 * the blog's rows (`blogSitemapRows`, read beside the pages). Catalog URLs are not listed yet
 * (docs/pages.md, Later).
 */
export function sitemapXml(
    sitemap: Schemas["StorefrontPageSitemap"],
    extra: readonly SitemapRow[] = [],
    locales: readonly string[] = SHOP_LOCALES,
): string {
    const rows = localizedRows(sitemap.base_url, (locale) => (locale === "en" ? "/en" : "/"), { has_en: true }, null, locales);
    for (const entry of sitemap.entries) {
        const lastmod = day(entry.lastmod);
        rows.push(...localizedRows(sitemap.base_url, (locale) => pagePath(entry.slug, locale), entry, lastmod, locales));
    }
    rows.push(...extra);
    const body = rows
        .map((row) => `<url><loc>${xml(row.loc)}</loc>${row.lastmod ? `<lastmod>${row.lastmod}</lastmod>` : ""}</url>`)
        .join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

/**
 * The shop paths search engines should skip (personal, transactional or editor), in both locales where
 * localized. Payable sales-invoice links are named by their folder with the slash: a robots rule is a
 * prefix, and a bare `/i` would also cover every other path that starts with an i.
 */
export const ROBOTS_DISALLOW = [
    ...[routes.cart, routes.checkout.start, routes.account.overview, routes.login, routes.search].map((route) =>
        route.generate(),
    ),
    `${SALES_INVOICE_PATH}/`,
];

/** The shop's `/robots.txt`. */
export function robotsTxt(baseUrl: string, locales: readonly string[] = SHOP_LOCALES): string {
    const lines = [
        "User-agent: *",
        "Allow: /",
        ...ROBOTS_DISALLOW.flatMap((path) => [`Disallow: ${path}`, ...(locales.includes("en") ? [`Disallow: /en${path}`] : [])]),
        "Disallow: /__editor",
        "Disallow: /api",
        "",
        `Sitemap: ${absolute(baseUrl, "/sitemap.xml")}`,
    ];
    return `${lines.join("\n")}\n`;
}
