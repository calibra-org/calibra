import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { JsonLd } from "#/components/seo/json-ld";
import { sitemapXml } from "#/lib/content-page/seo";

import {
    archiveMetadata,
    archiveStructuredData,
    BLOG_FEED_PATH,
    blogMetadata,
    blogPath,
    blogSitemapRows,
    blogStructuredData,
    headline,
    postImages,
    postMetadata,
    postPath,
    postStructuredData,
    type SeoPost,
} from "./seo";

const BASE = "https://shop.example";
/** The shop with English switched on (`SHOP_LOCALES` is Persian only for now). */
const BOTH = ["fa", "en"];
const SLUG = "راهنمای-خرید";
const ENCODED = encodeURIComponent(SLUG);

const post = (over: Partial<SeoPost> = {}): SeoPost => ({
    slug: SLUG,
    title: "راهنمای خرید گوشی",
    excerpt: "چکیدهٔ خودکار",
    seo: { title: null, description: null },
    noindex: false,
    has_en: false,
    published_at: "2026-11-20T10:00:00.000Z",
    content_updated_at: "2026-12-01T08:00:00.000Z",
    author_name: "سارا",
    primary_category: { id: 3, slug: "guides", name: "راهنما" },
    tags: [
        { id: 1, slug: "iphone", name: "آیفون" },
        { id: 2, slug: "battery", name: "باتری" },
    ],
    word_count: 640,
    comment_count: 0,
    ...over,
});

const labels = { home: "خانه", blog: "مجله" };

describe("blog paths", () => {
    it("encodes a post slug once and prefixes English", () => {
        assert.equal(postPath(SLUG, "fa"), `/blog/${ENCODED}`);
        assert.equal(postPath(SLUG, "en"), `/en/blog/${ENCODED}`);
        assert.equal(blogPath(1, "fa"), "/blog");
        assert.equal(blogPath(3, "en"), "/en/blog/page/3");
    });

    it("cuts a long headline on a word, at most 110 characters", () => {
        const long = "کلمه ".repeat(40).trim();
        const cut = headline(long);
        assert.ok(cut.length <= 110);
        assert.ok(cut.endsWith("…"));
        assert.equal(headline("کوتاه"), "کوتاه");
    });
});

describe("post metadata", () => {
    it("uses the plain title, the excerpt and an article Open Graph with the large card", () => {
        const meta = postMetadata({ post: post(), locale: "fa", baseUrl: BASE, image: "https://cdn/x.webp" });
        assert.equal(meta.title, "راهنمای خرید گوشی");
        assert.equal(meta.description, "چکیدهٔ خودکار");
        assert.equal(meta.openGraph.type, "article");
        assert.equal(meta.openGraph.publishedTime, "2026-11-20T10:00:00.000Z");
        assert.equal(meta.openGraph.modifiedTime, "2026-12-01T08:00:00.000Z");
        assert.deepEqual(meta.openGraph.authors, ["سارا"]);
        const handle = postMetadata({ post: post({ author_name: "admin" }), locale: "fa", baseUrl: BASE, shopName: "ولتا" });
        assert.equal(handle.openGraph.authors, undefined, "a login handle is never an article:author");
        assert.equal(meta.openGraph.section, "راهنما");
        assert.deepEqual(meta.openGraph.tags, ["آیفون", "باتری"]);
        assert.deepEqual(meta.openGraph.images, [{ url: "https://cdn/x.webp" }]);
        assert.deepEqual(meta.twitter, { card: "summary_large_image" });
        assert.equal(meta.alternates.types["application/rss+xml"], BLOG_FEED_PATH);
        assert.equal(meta.robots, undefined);
    });

    it("takes the SEO title as the whole <title> and the SEO description first", () => {
        const meta = postMetadata({
            post: post({ seo: { title: "خرید گوشی ۱۴۰۵", description: "توضیح سئو" } }),
            locale: "fa",
            baseUrl: BASE,
        });
        assert.deepEqual(meta.title, { absolute: "خرید گوشی ۱۴۰۵" });
        assert.equal(meta.description, "توضیح سئو");
    });

    it("is self-canonical in the locale its text is in, with hreflang only for written languages", () => {
        const persianOnly = postMetadata({ post: post(), locale: "en", baseUrl: BASE, locales: BOTH });
        assert.equal(persianOnly.alternates.canonical, `/blog/${ENCODED}`);
        assert.deepEqual(persianOnly.alternates.languages, { fa: `/blog/${ENCODED}`, "x-default": `/blog/${ENCODED}` });
        const both = postMetadata({ post: post({ has_en: true }), locale: "en", baseUrl: BASE, locales: BOTH });
        assert.equal(both.alternates.canonical, `/en/blog/${ENCODED}`);
        assert.equal(both.alternates.languages?.en, `/en/blog/${ENCODED}`);
        assert.equal(both.metadataBase?.toString(), `${BASE}/`);
    });

    it("keeps follow on a noindex post and leaves out guessed URLs without an origin", () => {
        const meta = postMetadata({ post: post({ noindex: true }), locale: "fa", baseUrl: null });
        assert.deepEqual(meta.robots, { index: false, follow: true });
        assert.equal(meta.alternates.canonical, undefined);
        assert.equal(meta.openGraph.url, undefined);
    });
});

describe("blog list metadata", () => {
    it("is canonical at /blog for page 1 and at /blog/page/n after it", () => {
        const first = blogMetadata({ page: 1, locale: "fa", baseUrl: BASE, title: "مجله", locales: BOTH });
        assert.equal(first.alternates.canonical, "/blog");
        assert.deepEqual(first.alternates.languages, { fa: "/blog", en: "/en/blog", "x-default": "/blog" });
        const third = blogMetadata({ page: 3, locale: "en", baseUrl: BASE, title: "Blog", pageLabel: "Page 3" });
        assert.equal(third.alternates.canonical, "/en/blog/page/3");
        assert.equal(third.title, "Blog – Page 3");
        assert.equal(third.alternates.types["application/rss+xml"], BLOG_FEED_PATH);
    });
});

describe("post share images", () => {
    type ImagePost = Parameters<typeof postImages>[0];
    const cover = { media_id: 2, url: "https://cdn/cover.webp", width: 1200, height: 630, mime: "image/webp", alt: null };
    const refs = { media: { "1": { url: "https://cdn/og.webp", width: 1200, height: 630, mime: "image/webp" } } };

    it("lists the Open Graph image, then the cover, then the shop logo", () => {
        const images = postImages({ og_image: { media_id: 1 }, cover, refs } as unknown as ImagePost, "https://cdn/logo.png");
        assert.deepEqual(images, ["https://cdn/og.webp", "https://cdn/cover.webp", "https://cdn/logo.png"]);
    });

    it("skips what is missing and never repeats a URL", () => {
        const images = postImages({ og_image: { media_id: 9 }, cover, refs } as unknown as ImagePost, cover.url);
        assert.deepEqual(images, ["https://cdn/cover.webp"]);
        assert.deepEqual(postImages({ og_image: null, cover: null, refs } as unknown as ImagePost, null), []);
    });
});

describe("blog JSON-LD", () => {
    it("counts the post's public comments", () => {
        const [posting] = postStructuredData({
            post: post({ comment_count: 7 }),
            locale: "fa",
            baseUrl: BASE,
            shopName: "ولتا",
            shopLogo: null,
            labels,
            images: [],
        });
        assert.equal(posting!.commentCount, 7);
    });

    it("describes a post as a BlogPosting with a breadcrumb through the blog", () => {
        const [posting, crumbs] = postStructuredData({
            post: post(),
            locale: "fa",
            baseUrl: BASE,
            shopName: "ولتا",
            shopLogo: "https://cdn/logo.png",
            labels,
            images: ["https://cdn/cover.webp"],
        });
        assert.equal(posting!["@type"], "BlogPosting");
        assert.equal(posting!.headline, "راهنمای خرید گوشی");
        assert.deepEqual(posting!.author, { "@type": "Person", name: "سارا" });
        assert.equal(posting!.dateModified, "2026-12-01T08:00:00.000Z");
        assert.equal(posting!.wordCount, 640);
        assert.equal(posting!.inLanguage, "fa");
        assert.equal(posting!.articleSection, "راهنما");
        assert.equal(posting!.keywords, "آیفون, باتری");
        assert.deepEqual(posting!.publisher, {
            "@type": "Organization",
            name: "ولتا",
            url: `${BASE}/`,
            logo: { "@type": "ImageObject", url: "https://cdn/logo.png" },
        });
        assert.equal(posting!.mentions, undefined, "no products named, no mentions");
        assert.equal(posting!.commentCount, undefined, "no public comments, no count");
        assert.equal(crumbs!["@type"], "BreadcrumbList");
        const items = crumbs!.itemListElement as Array<{ name: string; item: string }>;
        assert.deepEqual(
            items.map((item) => [item.name, item.item]),
            [
                ["خانه", `${BASE}/`],
                ["مجله", `${BASE}/blog`],
                ["راهنما", `${BASE}/blog/category/guides`],
                ["راهنمای خرید گوشی", `${BASE}/blog/${ENCODED}`],
            ],
        );
        assert.deepEqual(
            items.map((item) => (item as unknown as { position: number }).position),
            [1, 2, 3, 4],
        );
    });

    it("skips the category crumb of a post without a category", () => {
        const [, crumbs] = postStructuredData({
            post: post({ primary_category: null }),
            locale: "fa",
            baseUrl: BASE,
            shopName: "ولتا",
            shopLogo: null,
            labels,
            images: [],
        });
        const items = crumbs!.itemListElement as Array<{ name: string }>;
        assert.deepEqual(
            items.map((item) => item.name),
            ["خانه", "مجله", "راهنمای خرید گوشی"],
        );
    });

    it("credits the shop as an Organization when the stored author is a login handle or empty", () => {
        for (const author_name of ["admin", "sara.k", null]) {
            const [posting] = postStructuredData({
                post: post({ author_name }),
                locale: "fa",
                baseUrl: BASE,
                shopName: "ولتا",
                shopLogo: "https://cdn/logo.png",
                labels,
                images: [],
            });
            assert.deepEqual(posting!.author, posting!.publisher, String(author_name));
            assert.equal((posting!.author as { "@type": string })["@type"], "Organization");
            assert.ok(!JSON.stringify(posting).includes('"admin"'));
        }
    });

    it("lists the products a post names as mentions with an IRR offer, absolute URLs", () => {
        const [posting] = postStructuredData({
            post: post(),
            locale: "fa",
            baseUrl: BASE,
            shopName: "ولتا",
            shopLogo: null,
            labels,
            images: [],
            mentions: [
                { name: "گوشی الف", url: "/product/a", image: "https://cdn/a.webp", price: 300_000_000, inStock: true },
                { name: "گوشی ب", url: "https://other.example/product/b", price: 120_000_000, inStock: false },
                { name: "بی‌قیمت", url: "/product/c", price: null, inStock: true },
            ],
        });
        const mentions = posting!.mentions as Array<Record<string, unknown>>;
        assert.equal(mentions.length, 3);
        assert.deepEqual(mentions[0], {
            "@type": "Product",
            name: "گوشی الف",
            url: `${BASE}/product/a`,
            image: "https://cdn/a.webp",
            offers: {
                "@type": "Offer",
                price: 300_000_000,
                priceCurrency: "IRR",
                availability: "https://schema.org/InStock",
            },
        });
        assert.equal(mentions[1]!.url, "https://other.example/product/b");
        assert.equal((mentions[1]!.offers as { availability: string }).availability, "https://schema.org/OutOfStock");
        assert.equal(mentions[2]!.offers, undefined, "an unpriced product carries no offer");
    });

    it("never lets a title close the script element", () => {
        const [posting] = postStructuredData({
            post: post({ title: '</script><script>alert("x")</script>' }),
            locale: "fa",
            baseUrl: BASE,
            shopName: "</script>",
            shopLogo: null,
            labels,
            images: [],
        });
        const html = renderToStaticMarkup(createElement(() => JsonLd({ data: posting })));
        assert.equal(html.match(/<\/script>/g)?.length, 1, "only the element's own closing tag");
        assert.ok(!html.includes("<script>alert"));
    });

    it("lists a page of posts as a CollectionPage", () => {
        const [collection] = blogStructuredData({
            page: 2,
            locale: "fa",
            baseUrl: BASE,
            title: "مجله",
            labels,
            posts: [{ slug: SLUG, title: "راهنما", has_en: false }],
        });
        assert.equal(collection!["@type"], "CollectionPage");
        assert.equal(collection!.url, `${BASE}/blog/page/2`);
        const list = (collection!.mainEntity as { itemListElement: Array<{ url: string }> }).itemListElement;
        assert.equal(list[0]!.url, `${BASE}/blog/${ENCODED}`);
    });
});

const CATEGORY = "موبایل";
const CATEGORY_ENC = encodeURIComponent(CATEGORY);

const category = (over: Partial<Parameters<typeof archiveMetadata>[0]["archive"]> = {}) => ({
    slug: CATEGORY,
    name: "موبایل",
    has_en: false,
    description: "راهنمای خرید گوشی",
    seo: { title: null, description: null },
    noindex: false,
    parents: [{ slug: "guides", name: "راهنما" }],
    ...over,
});

describe("archive metadata", () => {
    it("is self-canonical per page, with the category's description and the RSS alternate", () => {
        const first = archiveMetadata({
            kind: "category",
            archive: category(),
            page: 1,
            locale: "fa",
            baseUrl: BASE,
            locales: BOTH,
            title: "موبایل",
        });
        assert.equal(first.title, "موبایل");
        assert.equal(first.description, "راهنمای خرید گوشی");
        assert.equal(first.alternates.canonical, `/blog/category/${CATEGORY_ENC}`);
        assert.deepEqual(first.alternates.languages, {
            fa: `/blog/category/${CATEGORY_ENC}`,
            "x-default": `/blog/category/${CATEGORY_ENC}`,
        });
        assert.equal(first.alternates.types["application/rss+xml"], BLOG_FEED_PATH);
        assert.equal(first.robots, undefined);
        const second = archiveMetadata({
            kind: "category",
            archive: category(),
            page: 2,
            locale: "fa",
            baseUrl: BASE,
            title: "موبایل",
            pageLabel: "صفحهٔ ۲",
        });
        assert.equal(second.title, "موبایل – صفحهٔ ۲");
        assert.equal(second.alternates.canonical, `/blog/category/${CATEGORY_ENC}/page/2`);
    });

    it("takes the SEO title on the first page only and the SEO description first", () => {
        const archive = category({ seo: { title: "خرید گوشی | راهنما", description: "توضیح سئو" } });
        const first = archiveMetadata({ kind: "category", archive, page: 1, locale: "fa", baseUrl: BASE, title: "موبایل" });
        assert.deepEqual(first.title, { absolute: "خرید گوشی | راهنما" });
        assert.equal(first.description, "توضیح سئو");
        const later = archiveMetadata({
            kind: "category",
            archive,
            page: 3,
            locale: "fa",
            baseUrl: BASE,
            title: "موبایل",
            pageLabel: "۳",
        });
        assert.equal(later.title, "موبایل – ۳");
    });

    it("points the English URL of a Persian-only archive at the Persian one; written English is its own", () => {
        const persian = archiveMetadata({
            kind: "tag",
            archive: { slug: "iphone", name: "آیفون", has_en: false },
            page: 1,
            locale: "en",
            baseUrl: BASE,
            locales: BOTH,
            title: "Tag: آیفون",
            fallbackDescription: "Posts tagged آیفون",
        });
        assert.equal(persian.alternates.canonical, "/blog/tag/iphone");
        assert.equal(persian.description, "Posts tagged آیفون");
        const english = archiveMetadata({
            kind: "tag",
            archive: { slug: "iphone", name: "iPhone", has_en: true },
            page: 2,
            locale: "en",
            baseUrl: BASE,
            locales: BOTH,
            title: "Tag: iPhone",
        });
        assert.equal(english.alternates.canonical, "/en/blog/tag/iphone/page/2");
        assert.deepEqual(english.alternates.languages, {
            fa: "/blog/tag/iphone/page/2",
            en: "/en/blog/tag/iphone/page/2",
            "x-default": "/blog/tag/iphone/page/2",
        });
    });

    it("keeps follow on a noindex category and leaves out guessed URLs without an origin", () => {
        const hidden = archiveMetadata({
            kind: "category",
            archive: category({ noindex: true }),
            page: 1,
            locale: "fa",
            baseUrl: null,
            title: "موبایل",
        });
        assert.deepEqual(hidden.robots, { index: false, follow: true });
        assert.equal(hidden.alternates.canonical, undefined);
        assert.equal(hidden.metadataBase, undefined);
    });
});

describe("archive JSON-LD", () => {
    it("lists an archive page as a CollectionPage with breadcrumbs through its ancestors", () => {
        const [collection, crumbs] = archiveStructuredData({
            kind: "category",
            archive: category(),
            page: 2,
            locale: "fa",
            baseUrl: BASE,
            title: "موبایل",
            labels,
            posts: [{ slug: SLUG, title: "راهنما", has_en: false }],
        });
        assert.equal(collection!["@type"], "CollectionPage");
        assert.equal(collection!.url, `${BASE}/blog/category/${CATEGORY_ENC}/page/2`);
        assert.equal(collection!.description, "راهنمای خرید گوشی");
        assert.deepEqual(collection!.about, { "@type": "Thing", name: "موبایل" });
        const list = (collection!.mainEntity as { itemListElement: Array<{ url: string }> }).itemListElement;
        assert.equal(list[0]!.url, `${BASE}/blog/${ENCODED}`);
        const items = crumbs!.itemListElement as Array<{ name: string; item: string; position: number }>;
        assert.deepEqual(
            items.map((item) => [item.position, item.name, item.item]),
            [
                [1, "خانه", `${BASE}/`],
                [2, "مجله", `${BASE}/blog`],
                [3, "راهنما", `${BASE}/blog/category/guides`],
                [4, "موبایل", `${BASE}/blog/category/${CATEGORY_ENC}`],
            ],
        );
    });

    it("never lets a tag name close the script element", () => {
        const [collection] = archiveStructuredData({
            kind: "tag",
            archive: { slug: "x", name: "</script><script>alert(1)</script>", has_en: false },
            page: 1,
            locale: "fa",
            baseUrl: BASE,
            title: "</script><script>alert(1)</script>",
            labels,
            posts: [],
        });
        const html = renderToStaticMarkup(createElement(() => JsonLd({ data: collection })));
        assert.equal(html.match(/<\/script>/g)?.length, 1);
    });
});

describe("blog sitemap rows", () => {
    const SITEMAP: Parameters<typeof blogSitemapRows>[0] = {
        base_url: BASE,
        entries: [
            { kind: "index", slug: "", has_en: false, lastmod: "2026-12-01T08:00:00Z" },
            { kind: "post", slug: SLUG, has_en: false, lastmod: "2026-12-01T08:00:00Z" },
            { kind: "post", slug: "en-post", has_en: true, lastmod: "2026-11-02T08:00:00Z" },
            { kind: "category", slug: CATEGORY, has_en: false, lastmod: "2026-12-01T08:00:00Z" },
            { kind: "category", slug: "guides", has_en: true, lastmod: "2026-11-30T08:00:00Z" },
            { kind: "tag", slug: "iphone", has_en: false, lastmod: "2026-12-01T08:00:00Z" },
        ],
    };

    it("lists Persian addresses only while the shop serves only Persian", () => {
        const rows = blogSitemapRows(SITEMAP);
        assert.equal(rows.length, SITEMAP.entries.length);
        assert.ok(rows.every((row) => !row.loc.startsWith(`${BASE}/en`)));
    });

    it("lists the index in both locales, posts and archives (English only when written)", () => {
        const rows = blogSitemapRows(SITEMAP, BOTH);
        assert.deepEqual(
            rows.map((row) => row.loc),
            [
                `${BASE}/blog`,
                `${BASE}/en/blog`,
                `${BASE}/blog/${ENCODED}`,
                `${BASE}/blog/en-post`,
                `${BASE}/en/blog/en-post`,
                `${BASE}/blog/category/${CATEGORY_ENC}`,
                `${BASE}/blog/category/guides`,
                `${BASE}/en/blog/category/guides`,
                `${BASE}/blog/tag/iphone`,
            ],
        );
        assert.equal(rows.at(-2)!.lastmod, "2026-11-30");
        assert.equal(rows[2]!.lastmod, "2026-12-01");
        const xml = sitemapXml({ base_url: BASE, entries: [] }, rows);
        assert.ok(xml.includes(`<loc>${BASE}/blog/${ENCODED}</loc><lastmod>2026-12-01</lastmod>`));
    });
});
