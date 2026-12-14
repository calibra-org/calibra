import { postSlugPath } from "@raayti/links";
import type { StorefrontSchemas } from "@raayti/sdk";

import { absolute, day, type SitemapRow } from "#/lib/content-page/seo";

import { blogIndexPath } from "./proxy-posts";

type Schemas = StorefrontSchemas["schemas"];

/**
 * The blog's SEO, pure (blog spec §7.5): metadata for the index and a post (title, description,
 * self-canonical, hreflang, `noindex`, the RSS alternate, Open Graph `article`, the large Twitter
 * card), the JSON-LD graphs (`BlogPosting` + `BreadcrumbList`, `CollectionPage` for a list page),
 * and the blog's sitemap rows. Both templates call these, so the two trees never disagree on a URL.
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

const DEFAULT_LOCALE = "fa";

/** The blog's RSS feed (Persian only in v1). */
export const BLOG_FEED_PATH = "/blog/feed.xml";

/** `path` in `locale` (`/blog`, `/en/blog`). */
export function localizedPath(path: string, locale: string): string {
    return `${locale === DEFAULT_LOCALE ? "" : `/${locale}`}${path}`;
}

/** The visitor path of a post in a locale (`/blog/x`, `/en/blog/x`), its slug encoded once. */
export function postPath(slug: string, locale: string): string {
    return localizedPath(postSlugPath(slug), locale);
}

/** The visitor path of the blog index page `page` in a locale (`/blog`, `/en/blog/page/2`). */
export function blogPath(page: number, locale: string): string {
    return localizedPath(blogIndexPath(page), locale);
}

/** The locale a post's TEXT is shown in: English only when the post has an English title (else Persian). */
export function postContentLocale(post: Pick<SeoPost, "has_en">, locale: string): "fa" | "en" {
    return locale === "en" && post.has_en ? "en" : "fa";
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
 * A blog list page's metadata (the index; WP15b's archives reuse it). Page 1 is canonical at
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
}): BlogMetadata {
    const { post, locale } = input;
    const shown = postContentLocale(post, locale);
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
            ...(post.author_name ? { authors: [post.author_name] } : {}),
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

/**
 * A post's JSON-LD: a `BlogPosting` (headline ≤110, description, images, dates, the author as a
 * `Person` by name only, the shop as publisher, word count, language, section and keywords) and its
 * `BreadcrumbList` (home › blog › post). Rendered only through `components/seo/json-ld.ts` (which
 * escapes `<`), never in a preview.
 */
export function postStructuredData(input: {
    post: SeoPost;
    locale: string;
    baseUrl: string | null;
    shopName: string;
    shopLogo: string | null;
    labels: BlogCrumbLabels;
    images: string[];
}): Record<string, unknown>[] {
    const { post, locale, labels } = input;
    const shown = postContentLocale(post, locale);
    const url = (path: string) => (input.baseUrl ? absolute(input.baseUrl, path) : path);
    const postUrl = url(postPath(post.slug, shown));
    const description = text(post.seo.description) ?? text(post.excerpt);
    const keywords = post.tags.map((tag) => tag.name).filter(Boolean);
    const posting: Record<string, unknown> = {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        headline: headline(post.title),
        ...(description ? { description } : {}),
        ...(input.images.length > 0 ? { image: input.images } : {}),
        datePublished: post.published_at,
        dateModified: post.content_updated_at ?? post.published_at,
        ...(post.author_name ? { author: { "@type": "Person", name: post.author_name } } : {}),
        publisher: {
            "@type": "Organization",
            name: input.shopName,
            ...(input.shopLogo ? { logo: { "@type": "ImageObject", url: input.shopLogo } } : {}),
        },
        mainEntityOfPage: { "@type": "WebPage", "@id": postUrl },
        url: postUrl,
        wordCount: post.word_count,
        inLanguage: shown,
        ...(post.primary_category ? { articleSection: post.primary_category.name } : {}),
        ...(keywords.length > 0 ? { keywords: keywords.join(", ") } : {}),
    };
    return [
        posting,
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
                { "@type": "ListItem", position: 1, name: labels.home, item: url(shown === "fa" ? "/" : "/en") },
                { "@type": "ListItem", position: 2, name: labels.blog, item: url(blogPath(1, shown)) },
                { "@type": "ListItem", position: 3, name: post.title, item: postUrl },
            ],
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
                    url: url(postPath(post.slug, postContentLocale(post, locale))),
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
 * The blog's `/sitemap.xml` rows: the index and every live, indexable post (the Persian URL, plus
 * the English one when the post has English), with `lastmod`. Category and tag archives are listed
 * once their pages ship (WP15b); until then their entries are skipped, so the sitemap never names a
 * 404.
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
        }
    }
    return rows;
}
