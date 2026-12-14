import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { JsonLd } from "#/components/seo/json-ld";
import { sitemapXml } from "#/lib/content-page/seo";

import {
    BLOG_FEED_PATH,
    blogMetadata,
    blogPath,
    blogSitemapRows,
    blogStructuredData,
    headline,
    postMetadata,
    postPath,
    postStructuredData,
    type SeoPost,
} from "./seo";

const BASE = "https://shop.example";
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
        const persianOnly = postMetadata({ post: post(), locale: "en", baseUrl: BASE });
        assert.equal(persianOnly.alternates.canonical, `/blog/${ENCODED}`);
        assert.deepEqual(persianOnly.alternates.languages, { fa: `/blog/${ENCODED}`, "x-default": `/blog/${ENCODED}` });
        const both = postMetadata({ post: post({ has_en: true }), locale: "en", baseUrl: BASE });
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
        const first = blogMetadata({ page: 1, locale: "fa", baseUrl: BASE, title: "مجله" });
        assert.equal(first.alternates.canonical, "/blog");
        assert.deepEqual(first.alternates.languages, { fa: "/blog", en: "/en/blog", "x-default": "/blog" });
        const third = blogMetadata({ page: 3, locale: "en", baseUrl: BASE, title: "Blog", pageLabel: "Page 3" });
        assert.equal(third.alternates.canonical, "/en/blog/page/3");
        assert.equal(third.title, "Blog – Page 3");
        assert.equal(third.alternates.types["application/rss+xml"], BLOG_FEED_PATH);
    });
});

describe("blog JSON-LD", () => {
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
            logo: { "@type": "ImageObject", url: "https://cdn/logo.png" },
        });
        assert.equal(crumbs!["@type"], "BreadcrumbList");
        const items = crumbs!.itemListElement as Array<{ name: string; item: string }>;
        assert.deepEqual(
            items.map((item) => [item.name, item.item]),
            [
                ["خانه", `${BASE}/`],
                ["مجله", `${BASE}/blog`],
                ["راهنمای خرید گوشی", `${BASE}/blog/${ENCODED}`],
            ],
        );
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

describe("blog sitemap rows", () => {
    it("lists the index in both locales and posts (English only when written), never an archive yet", () => {
        const rows = blogSitemapRows({
            base_url: BASE,
            entries: [
                { kind: "index", slug: "", has_en: false, lastmod: "2026-12-01T08:00:00Z" },
                { kind: "post", slug: SLUG, has_en: false, lastmod: "2026-12-01T08:00:00Z" },
                { kind: "post", slug: "en-post", has_en: true, lastmod: "2026-11-02T08:00:00Z" },
                { kind: "category", slug: "guides", has_en: false, lastmod: "2026-12-01T08:00:00Z" },
                { kind: "tag", slug: "iphone", has_en: false, lastmod: "2026-12-01T08:00:00Z" },
            ],
        });
        assert.deepEqual(
            rows.map((row) => row.loc),
            [`${BASE}/blog`, `${BASE}/en/blog`, `${BASE}/blog/${ENCODED}`, `${BASE}/blog/en-post`, `${BASE}/en/blog/en-post`],
        );
        assert.equal(rows[2]!.lastmod, "2026-12-01");
        const xml = sitemapXml({ base_url: BASE, entries: [] }, rows);
        assert.ok(xml.includes(`<loc>${BASE}/blog/${ENCODED}</loc><lastmod>2026-12-01</lastmod>`));
    });
});
