import { postSlugPath } from "@raayti/links";
import type { StorefrontSchemas } from "@raayti/sdk";

import { absolute, contentLocale, day, localizedPath, type SitemapRow } from "#/lib/content-page/seo";
import { encodedHref } from "#/lib/routes";

import { publicByline } from "./author";
import { archiveHref, type ArchiveKind, blogIndexHref } from "./paths";

type Schemas = StorefrontSchemas["schemas"];

/**
 * The blog's SEO, pure (blog spec §7.5): metadata for the index, a category or tag archive and a
 * post (title, description, self-canonical, hreflang, `noindex`, the RSS alternate, Open Graph
 * `article`, the large Twitter card), the JSON-LD graphs (`BlogPosting` + `BreadcrumbList`,
 * `CollectionPage` for a list page), and the blog's sitemap rows. Both templates call these, so the two trees never disagree on a URL.
 */

/** The post fields SEO reads (a `StorefrontPost` without its body). */
export type SeoPost = Pick<
    Schemas["StorefrontPost"],
    | "slug"
    | "title"
    | "excerpt"
    | "seo"
    | "noindex"
    | "has_en"
    | "published_at"
    | "content_updated_at"
    | "author_name"
    | "primary_category"
    | "tags"
    | "word_count"
    | "comment_count"
>;

/** What `generateMetadata` returns for a blog page (a subset of Next's `Metadata`, kept plain for tests). */
export interface BlogMetadata {
    title: string | { absolute: string };
    description?: string;
    metadataBase?: URL;
    alternates: {
        canonical?: string;
        languages?: Record<string, string>;
        types: Record<string, string>;
    };
    robots?: { index: false; follow: true };
    openGraph: {
        type: "website" | "article";
        title: string;
        description?: string;
        url?: string;
        images?: { url: string }[];
        publishedTime?: string;
        modifiedTime?: string;
        authors?: string[];
        section?: string;
        tags?: string[];
    };
    twitter?: { card: "summary_large_image" };
}

/** The blog's RSS feed (Persian only in v1). */
export const BLOG_FEED_PATH = "/blog/feed.xml";

/** The visitor path of a post in a locale (`/blog/x`, `/en/blog/x`), its slug encoded once. */
export function postPath(slug: string, locale: string): string {
    return localizedPath(postSlugPath(slug), locale);
}

/** The visitor path of the blog index page `page` in a locale (`/blog`, `/en/blog/page/2`). */
export function blogPath(page: number, locale: string): string {
    return localizedPath(encodedHref(blogIndexHref(page)), locale);
}

/** The visitor path of an archive's page `page` in a locale (`/blog/category/x`, `/en/blog/tag/y/page/2`). */
export function archiveLocalizedPath(kind: ArchiveKind, slug: string, page: number, locale: string): string {
    return localizedPath(encodedHref(archiveHref(kind, slug, page)), locale);
}

const text = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);

/** A headline schema.org accepts (at most 110 characters, cut on a word). */
export function headline(title: string, max = 110): string {
    const clean = title.trim();
    if (clean.length <= max) return clean;
    const cut = clean.slice(0, max - 1);
    const space = cut.lastIndexOf(" ");
    return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * A blog list page's metadata (the index; archives use {@link archiveMetadata}). Page 1 is canonical at
 * `/blog`; page `n` at `/blog/page/n`, so search engines index each page of posts once. The index
 * exists in both locales (its chrome is translated), so both are alternates.
 */
export function blogMetadata(input: {
    page: number;
    locale: string;
    baseUrl: string | null;
    title: string;
    description?: string | null;
    /** The shop logo, for link previews. */
    image?: string | null;
    /** Text after the title of a page past the first («صفحهٔ ۲»). */
    pageLabel?: string | null;
}): BlogMetadata {
    const { page, locale } = input;
    const title = page > 1 && input.pageLabel ? `${input.title} – ${input.pageLabel}` : input.title;
    const description = text(input.description) ?? undefined;
    const metadata: BlogMetadata = {
        title,
        ...(description ? { description } : {}),
        alternates: { types: { "application/rss+xml": BLOG_FEED_PATH } },
        openGraph: {
            type: "website",
            title,
            ...(description ? { description } : {}),
            ...(input.image ? { images: [{ url: input.image }] } : {}),
        },
    };
    if (input.baseUrl) {
        const canonical = blogPath(page, locale);
        metadata.metadataBase = new URL(input.baseUrl);
        metadata.alternates.canonical = canonical;
        metadata.alternates.languages = { fa: blogPath(page, "fa"), en: blogPath(page, "en"), "x-default": blogPath(page, "fa") };
        metadata.openGraph.url = canonical;
    }
    return metadata;
}

/** The archive fields SEO reads (a category's or a tag's header; tags have no SEO fields of their own). */
export interface SeoArchive {
    slug: string;
    name: string;
    has_en: boolean;
    description?: string | null;
    seo?: { title: string | null; description: string | null };
    noindex?: boolean;
    parents?: ReadonlyArray<{ slug: string; name: string }>;
}

/**
 * A category or tag archive's metadata. The merchant's SEO title replaces the whole `<title>` on the
 * first page; later pages add their page label to the plain title. The description is the SEO
 * description, else the category's own, else `fallbackDescription` (the template's line for a tag).
 * Each page is self-canonical (`/blog/category/x`, `/blog/category/x/page/2`) in the locale the
 * archive's name is written in, so the English URL of a Persian-only category points at the Persian
 * one. A `noindex` category keeps `follow`.
 */
export function archiveMetadata(input: {
    kind: ArchiveKind;
    archive: SeoArchive;
    page: number;
    locale: string;
    baseUrl: string | null;
    /** The heading the page shows (the category's name, «برچسب: …» for a tag). */
    title: string;
    fallbackDescription?: string | null;
    image?: string | null;
    pageLabel?: string | null;
}): BlogMetadata {
    const { kind, archive, page, locale } = input;
    const shown = contentLocale(archive, locale);
    const override = page === 1 ? text(archive.seo?.title) : null;
    const plain = page > 1 && input.pageLabel ? `${input.title} – ${input.pageLabel}` : input.title;
    const description =
        text(archive.seo?.description) ?? text(archive.description) ?? text(input.fallbackDescription) ?? undefined;
    const metadata: BlogMetadata = {
        title: override ? { absolute: override } : plain,
        ...(description ? { description } : {}),
        alternates: { types: { "application/rss+xml": BLOG_FEED_PATH } },
        openGraph: {
            type: "website",
            title: override ?? plain,
            ...(description ? { description } : {}),
            ...(input.image ? { images: [{ url: input.image }] } : {}),
        },
    };
    if (archive.noindex) metadata.robots = { index: false, follow: true };
    if (input.baseUrl) {
        const path = (lang: string) => archiveLocalizedPath(kind, archive.slug, page, lang);
        const languages: Record<string, string> = { fa: path("fa") };
        if (archive.has_en) languages.en = path("en");
        languages["x-default"] = languages.fa!;
        metadata.metadataBase = new URL(input.baseUrl);
        metadata.alternates.canonical = path(shown);
        metadata.alternates.languages = languages;
        metadata.openGraph.url = path(shown);
    }
    return metadata;
}

/**
 * A post's metadata. The layouts wrap titles as `"%s | {shop}"`, so the plain title is returned; the
 * merchant's SEO title replaces the whole `<title>` (`{ absolute }`). The description is the SEO
 * description, else the post's excerpt (the manual one, else the automatic one). The canonical is
 * the post in the locale its text is in, so the English URL of a Persian-only post points at the
 * Persian one. `noindex` posts keep `follow`. Without the shop's origin the canonical and the
 * alternates are left out rather than guessed.
 */
export function postMetadata(input: {
    post: SeoPost;
    locale: string;
    baseUrl: string | null;
    /** The share image: the post's Open Graph image, else its cover, else the shop logo. */
    image?: string | null;
    /** The shop's name: a byline that is not a person's name ({@link publicByline}) is left out of `article:author`. */
    shopName?: string;
}): BlogMetadata {
    const { post, locale } = input;
    const byline = publicByline(post.author_name, input.shopName ?? "");
    const shown = contentLocale(post, locale);
    const override = text(post.seo.title);
    const description = text(post.seo.description) ?? text(post.excerpt) ?? undefined;
    const tags = post.tags.map((tag) => tag.name).filter(Boolean);
    const metadata: BlogMetadata = {
        title: override ? { absolute: override } : post.title,
        ...(description ? { description } : {}),
        alternates: { types: { "application/rss+xml": BLOG_FEED_PATH } },
        openGraph: {
            type: "article",
            title: override ?? post.title,
            ...(description ? { description } : {}),
            ...(input.image ? { images: [{ url: input.image }] } : {}),
            publishedTime: post.published_at,
            ...(post.content_updated_at ? { modifiedTime: post.content_updated_at } : {}),
            ...(byline.kind === "person" ? { authors: [byline.name] } : {}),
            ...(post.primary_category ? { section: post.primary_category.name } : {}),
            ...(tags.length > 0 ? { tags } : {}),
        },
        twitter: { card: "summary_large_image" },
    };
    if (post.noindex) metadata.robots = { index: false, follow: true };
    if (input.baseUrl) {
        const languages: Record<string, string> = { fa: postPath(post.slug, "fa") };
        if (post.has_en) languages.en = postPath(post.slug, "en");
        languages["x-default"] = languages.fa!;
        const canonical = postPath(post.slug, shown);
        metadata.metadataBase = new URL(input.baseUrl);
        metadata.alternates.canonical = canonical;
        metadata.alternates.languages = languages;
        metadata.openGraph.url = canonical;
    }
    return metadata;
}

/** The labels the breadcrumbs name (translated by the caller's template). */
export interface BlogCrumbLabels {
    home: string;
    blog: string;
}

/** Breadcrumb `ListItem`s, numbered from 1. */
function crumbList(items: ReadonlyArray<{ name: string; item: string }>): Record<string, unknown>[] {
    return items.map((entry, index) => ({ "@type": "ListItem", position: index + 1, name: entry.name, item: entry.item }));
}

/** The share images of a post, best first: its Open Graph image, its cover, the shop logo. */
export function postImages(
    post: Pick<Schemas["StorefrontPost"], "og_image" | "cover" | "refs">,
    logoUrl: string | null,
): string[] {
    const og = post.og_image ? post.refs.media[String(post.og_image.media_id)]?.url : undefined;
    return [og, post.cover?.url, logoUrl ?? undefined].filter(
        (url, index, all): url is string => !!url && all.indexOf(url) === index,
    );
}

/** A product a post names, as its JSON-LD lists it (the caller maps its own product type). */
export interface SeoProductMention {
    name: string;
    /** The product page, a path or an absolute URL. */
    url: string;
    image?: string | null;
    /** Minor units (rials), the currency the product page's own JSON-LD uses; `null` when unpriced. */
    price?: number | null;
    inStock: boolean;
}

/** One `Product` of a post's `mentions`: name, absolute URL, image and an `Offer` in IRR, as the product page states it. */
function productMention(entry: SeoProductMention, url: (path: string) => string): Record<string, unknown> {
    return {
        "@type": "Product",
        name: entry.name,
        url: /^https?:\/\//.test(entry.url) ? entry.url : url(entry.url),
        ...(entry.image ? { image: entry.image } : {}),
        ...(typeof entry.price === "number"
            ? {
                  offers: {
                      "@type": "Offer",
                      price: entry.price,
                      priceCurrency: "IRR",
                      availability: entry.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
                  },
              }
            : {}),
    };
}

/**
 * A post's JSON-LD: a `BlogPosting` (headline ≤110, description, images, dates, the author, the shop
 * as publisher, word count, language, section, keywords and the products it names as `mentions`) and
 * its `BreadcrumbList` (home › blog › primary category › post). The author follows the public byline
 * ({@link publicByline}): a person by name, or the shop itself as an `Organization` (name, home page,
 * logo) when the stored name is a handle or empty. Rendered only through `components/seo/json-ld.ts`
 * (which escapes `<`), never in a preview.
 */
export function postStructuredData(input: {
    post: SeoPost;
    locale: string;
    baseUrl: string | null;
    shopName: string;
    shopLogo: string | null;
    labels: BlogCrumbLabels;
    images: string[];
    /** The live products the post names, in reading order (deduplicated by the caller). */
    mentions?: readonly SeoProductMention[];
}): Record<string, unknown>[] {
    const { post, locale, labels } = input;
    const shown = contentLocale(post, locale);
    const url = (path: string) => (input.baseUrl ? absolute(input.baseUrl, path) : path);
    const postUrl = url(postPath(post.slug, shown));
    const description = text(post.seo.description) ?? text(post.excerpt);
    const keywords = post.tags.map((tag) => tag.name).filter(Boolean);
    const homeUrl = url(shown === "fa" ? "/" : "/en");
    const shop = {
        "@type": "Organization",
        name: input.shopName,
        url: homeUrl,
        ...(input.shopLogo ? { logo: { "@type": "ImageObject", url: input.shopLogo } } : {}),
    };
    const byline = publicByline(post.author_name, input.shopName);
    const mentions = (input.mentions ?? []).map((entry) => productMention(entry, url));
    const posting: Record<string, unknown> = {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        headline: headline(post.title),
        ...(description ? { description } : {}),
        ...(input.images.length > 0 ? { image: input.images } : {}),
        datePublished: post.published_at,
        dateModified: post.content_updated_at ?? post.published_at,
        author: byline.kind === "person" ? { "@type": "Person", name: byline.name } : shop,
        publisher: shop,
        mainEntityOfPage: { "@type": "WebPage", "@id": postUrl },
        url: postUrl,
        wordCount: post.word_count,
        ...(post.comment_count > 0 ? { commentCount: post.comment_count } : {}),
        inLanguage: shown,
        ...(post.primary_category ? { articleSection: post.primary_category.name } : {}),
        ...(keywords.length > 0 ? { keywords: keywords.join(", ") } : {}),
        ...(mentions.length > 0 ? { mentions } : {}),
    };
    return [
        posting,
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: crumbList([
                { name: labels.home, item: homeUrl },
                { name: labels.blog, item: url(blogPath(1, shown)) },
                ...(post.primary_category
                    ? [
                          {
                              name: post.primary_category.name,
                              item: url(archiveLocalizedPath("category", post.primary_category.slug, 1, shown)),
                          },
                      ]
                    : []),
                { name: post.title, item: postUrl },
            ]),
        },
    ];
}

/**
 * A blog list page's JSON-LD: the `CollectionPage` with its posts as an `ItemList`, and its
 * `BreadcrumbList` (home › blog).
 */
export function blogStructuredData(input: {
    page: number;
    locale: string;
    baseUrl: string | null;
    title: string;
    labels: BlogCrumbLabels;
    posts: Pick<Schemas["StorefrontPostCard"], "slug" | "title" | "has_en">[];
}): Record<string, unknown>[] {
    const { locale, labels } = input;
    const url = (path: string) => (input.baseUrl ? absolute(input.baseUrl, path) : path);
    const pageUrl = url(blogPath(input.page, locale));
    return [
        {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: input.title,
            url: pageUrl,
            inLanguage: locale,
            mainEntity: {
                "@type": "ItemList",
                itemListElement: input.posts.map((post, index) => ({
                    "@type": "ListItem",
                    position: index + 1,
                    url: url(postPath(post.slug, contentLocale(post, locale))),
                    name: post.title,
                })),
            },
        },
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
                { "@type": "ListItem", position: 1, name: labels.home, item: url(locale === "fa" ? "/" : "/en") },
                { "@type": "ListItem", position: 2, name: labels.blog, item: url(blogPath(1, locale)) },
            ],
        },
    ];
}

/**
 * A category or tag archive page's JSON-LD: the `CollectionPage` (`about` the category's or tag's
 * name) with its posts as an `ItemList`, and its `BreadcrumbList` (home › blog › the category's
 * ancestors › the archive). URLs are in the locale the archive's name is written in, as its
 * canonical is.
 */
export function archiveStructuredData(input: {
    kind: ArchiveKind;
    archive: SeoArchive;
    page: number;
    locale: string;
    baseUrl: string | null;
    title: string;
    labels: BlogCrumbLabels;
    posts: Pick<Schemas["StorefrontPostCard"], "slug" | "title" | "has_en">[];
}): Record<string, unknown>[] {
    const { kind, archive, locale, labels } = input;
    const shown = contentLocale(archive, locale);
    const url = (path: string) => (input.baseUrl ? absolute(input.baseUrl, path) : path);
    const archiveUrl = (slug: string, page = 1) => url(archiveLocalizedPath(kind, slug, page, shown));
    const description = text(archive.seo?.description) ?? text(archive.description);
    return [
        {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: input.title,
            ...(description ? { description } : {}),
            about: { "@type": "Thing", name: archive.name },
            url: archiveUrl(archive.slug, input.page),
            inLanguage: shown,
            mainEntity: {
                "@type": "ItemList",
                itemListElement: input.posts.map((post, index) => ({
                    "@type": "ListItem",
                    position: index + 1,
                    url: url(postPath(post.slug, contentLocale(post, locale))),
                    name: post.title,
                })),
            },
        },
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: crumbList([
                { name: labels.home, item: url(shown === "fa" ? "/" : "/en") },
                { name: labels.blog, item: url(blogPath(1, shown)) },
                ...(archive.parents ?? []).map((parent) => ({ name: parent.name, item: archiveUrl(parent.slug) })),
                { name: input.title, item: archiveUrl(archive.slug) },
            ]),
        },
    ];
}

/**
 * The blog's `/sitemap.xml` rows: the index, every live, indexable post and the archives the API
 * lists (indexable categories with live posts, tags with at least two), each by its Persian URL plus
 * the English one when it is written in English, with `lastmod`.
 */
export function blogSitemapRows(sitemap: Schemas["StorefrontPostSitemap"]): SitemapRow[] {
    const rows: SitemapRow[] = [];
    for (const entry of sitemap.entries) {
        const lastmod = day(entry.lastmod);
        if (entry.kind === "index") {
            rows.push({ loc: absolute(sitemap.base_url, blogPath(1, "fa")), lastmod });
            rows.push({ loc: absolute(sitemap.base_url, blogPath(1, "en")), lastmod });
        } else if (entry.kind === "post") {
            rows.push({ loc: absolute(sitemap.base_url, postPath(entry.slug, "fa")), lastmod });
            if (entry.has_en) rows.push({ loc: absolute(sitemap.base_url, postPath(entry.slug, "en")), lastmod });
        } else {
            const path = (locale: string) => archiveLocalizedPath(entry.kind as ArchiveKind, entry.slug, 1, locale);
            rows.push({ loc: absolute(sitemap.base_url, path("fa")), lastmod });
            if (entry.has_en) rows.push({ loc: absolute(sitemap.base_url, path("en")), lastmod });
        }
    }
    return rows;
}
