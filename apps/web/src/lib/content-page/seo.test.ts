import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { JsonLd, jsonLdText } from "#/components/seo/json-ld";

import { pageMetadata, pagePath, pageStructuredData, robotsTxt, type SeoPage, sitemapXml } from "./seo";

const page = (over: Partial<SeoPage> = {}): SeoPage => ({
    slug: "about",
    title: { fa: "درباره ما", en: "About us" },
    seo: { fa: { title: null, description: null }, en: { title: null, description: null } },
    noindex: false,
    has_en: true,
    published_at: "2026-11-20T10:00:00Z",
    ...over,
});

const BASE = "https://shop.example";
/** The shop with English switched on (`SHOP_LOCALES` is Persian only for now). */
const BOTH = ["fa", "en"];

describe("page metadata", () => {
    it("returns the plain title (the layout adds the shop once) and an absolute override", () => {
        assert.equal(pageMetadata({ page: page(), locale: "fa", excerpt: "", baseUrl: BASE }).title, "درباره ما");
        const seo = { fa: { title: "درباره فروشگاه", description: "متن" }, en: { title: null, description: null } };
        const meta = pageMetadata({ page: page({ seo }), locale: "fa", excerpt: "x", baseUrl: BASE });
        assert.deepEqual(meta.title, { absolute: "درباره فروشگاه" });
        assert.equal(meta.description, "متن");
    });

    it("falls back to the excerpt for the description", () => {
        assert.equal(pageMetadata({ page: page(), locale: "fa", excerpt: "چکیده", baseUrl: BASE }).description, "چکیده");
    });

    it("is self-canonical, with hreflang once the shop serves both languages", () => {
        const meta = pageMetadata({ page: page(), locale: "en", excerpt: "", baseUrl: BASE, locales: BOTH });
        assert.equal(meta.alternates?.canonical, "/en/pages/about");
        assert.deepEqual(meta.alternates?.languages, { fa: "/pages/about", en: "/en/pages/about", "x-default": "/pages/about" });
        assert.equal(meta.metadataBase?.toString(), `${BASE}/`);
    });

    it("names no other language while the shop serves only Persian, even for a page written in English", () => {
        const meta = pageMetadata({ page: page(), locale: "fa", excerpt: "", baseUrl: BASE });
        assert.deepEqual(meta.alternates, { canonical: "/pages/about" });
    });

    it("points an English URL of a Persian-only page at the Persian one", () => {
        const meta = pageMetadata({ page: page({ has_en: false }), locale: "en", excerpt: "", baseUrl: BASE, locales: BOTH });
        assert.equal(meta.alternates?.canonical, "/pages/about");
        assert.equal(meta.title, "درباره ما");
        assert.ok(!("en" in (meta.alternates?.languages ?? {})));
    });

    it("marks noindex pages and leaves out URLs without the shop's origin", () => {
        const meta = pageMetadata({ page: page({ noindex: true }), locale: "fa", excerpt: "", baseUrl: null });
        assert.deepEqual(meta.robots, { index: false, follow: true });
        assert.equal(meta.alternates, undefined);
    });

    it("encodes a Persian slug once", () => {
        assert.equal(pagePath("درباره", "fa"), `/pages/${encodeURIComponent("درباره")}`);
    });
});

describe("structured data", () => {
    it("never lets merchant text close the script element", () => {
        const data = pageStructuredData({
            page: page({ title: { fa: "</script><img src=x onerror=alert(1)>" } }),
            locale: "fa",
            baseUrl: BASE,
            shopName: "Shop",
            homeLabel: "Home",
            faq: [{ q: "q", a: "</script><img src=x onerror=alert(1)>" }],
            contact: null,
        });
        const html = renderToStaticMarkup(createElement(() => JsonLd({ data })));
        assert.ok(!html.toLowerCase().includes("</script<"));
        assert.equal(html.match(/<\/script/g)?.length, 1);
        assert.ok(!html.includes("<img"));
        assert.deepEqual(JSON.parse(jsonLdText(data)), data);
    });

    it("emits breadcrumbs always, FAQPage with questions and ContactPage with contact details", () => {
        const base = { page: page(), locale: "fa", baseUrl: BASE, shopName: "Shop", homeLabel: "خانه" };
        const plain = pageStructuredData({ ...base, faq: [], contact: null });
        assert.deepEqual(
            plain.map((item) => item["@type"]),
            ["BreadcrumbList"],
        );
        const full = pageStructuredData({
            ...base,
            faq: [{ q: "q", a: "a" }],
            contact: { phones: ["+982100000000"], email: null },
            preset: "contact",
        });
        assert.deepEqual(
            full.map((item) => item["@type"]),
            ["BreadcrumbList", "FAQPage", "ContactPage"],
        );
        const about = pageStructuredData({ ...base, faq: [], contact: { phones: [], email: "a@b.c" }, preset: "about" });
        assert.deepEqual(
            about.map((item) => item["@type"]),
            ["BreadcrumbList", "AboutPage"],
            "an About page with a contact block is not a ContactPage",
        );
        const landing = pageStructuredData({ ...base, faq: [], contact: { phones: [], email: "a@b.c" }, preset: "landing" });
        assert.equal(landing[1]!["@type"], "WebPage");
    });
});

describe("sitemap and robots", () => {
    const SITEMAP = {
        base_url: BASE,
        entries: [
            { slug: "about", has_en: true, lastmod: "2026-11-20T10:00:00Z" },
            { slug: "شرایط", has_en: false, lastmod: "2026-11-21T10:00:00Z" },
        ],
    };

    it("offers search engines no English address while the shop serves only Persian", () => {
        assert.ok(!sitemapXml(SITEMAP).includes(`${BASE}/en`));
        assert.ok(sitemapXml(SITEMAP).includes(`<loc>${BASE}/pages/about</loc>`));
        assert.ok(!robotsTxt(BASE).includes("/en/"));
    });

    it("lists the home page and each live page, English only when it exists", () => {
        const xml = sitemapXml(SITEMAP, [], BOTH);
        assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
        assert.ok(xml.includes(`<loc>${BASE}/</loc>`));
        assert.ok(xml.includes(`<loc>${BASE}/en/pages/about</loc><lastmod>2026-11-20</lastmod>`));
        assert.ok(xml.includes(`<loc>${BASE}/pages/${encodeURIComponent("شرایط")}</loc>`));
        assert.ok(!xml.includes(`${BASE}/en/pages/${encodeURIComponent("شرایط")}`));
    });

    it("disallows the personal paths in both locales and points at the sitemap", () => {
        const text = robotsTxt(BASE, BOTH);
        for (const path of [
            "/cart",
            "/en/cart",
            "/checkout",
            "/en/checkout",
            "/account",
            "/en/account",
            "/login",
            "/en/login",
            "/search",
            "/en/search",
            "/i/",
            "/en/i/",
            "/__editor",
            "/api",
        ]) {
            assert.ok(text.includes(`Disallow: ${path}\n`), path);
        }
        assert.ok(text.includes("Allow: /\n"));
        assert.ok(text.trimEnd().endsWith(`Sitemap: ${BASE}/sitemap.xml`));
    });
});
