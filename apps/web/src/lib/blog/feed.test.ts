import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { feedXml, rfc822 } from "./feed";

const BASE = "https://shop.example";
const SLUG = "راهنمای-خرید";

const feed = {
    base_url: BASE,
    shop: { name: "ولتا & شرکا", description: "فروشگاه <ابزار>", logo_url: "https://cdn/logo.png" },
    items: [
        {
            id: 1,
            slug: SLUG,
            title: 'راهنمای "خرید" <گوشی>',
            excerpt: "چکیده & توضیح",
            cover_url: "https://cdn/cover.webp",
            cover_mime: "image/webp",
            published_at: "2026-11-20T10:00:00.000Z",
            content_updated_at: "2026-12-01T08:00:00.000Z",
            author_name: "سارا",
            categories: ["راهنما", "موبایل"],
        },
        {
            id: 2,
            slug: "plain",
            title: "دومی",
            excerpt: "",
            cover_url: null,
            cover_mime: null,
            published_at: "2026-10-01T10:00:00.000Z",
            content_updated_at: null,
            author_name: null,
            categories: [],
        },
    ],
};

describe("the blog RSS feed", () => {
    const xml = feedXml(feed, { title: "مجله" });

    it("is RSS 2.0 with a self link, the shop as channel and Persian as its language", () => {
        assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
        assert.ok(xml.includes('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"'));
        assert.ok(xml.includes(`<atom:link href="${BASE}/blog/feed.xml" rel="self" type="application/rss+xml"/>`));
        assert.ok(xml.includes("<title>ولتا &amp; شرکا – مجله</title>"));
        assert.ok(xml.includes(`<link>${BASE}/blog</link>`));
        assert.ok(xml.includes("<description>فروشگاه &lt;ابزار&gt;</description>"));
        assert.ok(xml.includes("<language>fa</language>"));
        assert.ok(xml.includes(`<lastBuildDate>${rfc822("2026-12-01T08:00:00.000Z")}</lastBuildDate>`));
    });

    it("lists each post with an escaped summary, its author, categories and cover", () => {
        const url = `${BASE}/blog/${encodeURIComponent(SLUG)}`;
        assert.ok(xml.includes("<title>راهنمای &quot;خرید&quot; &lt;گوشی&gt;</title>"));
        assert.ok(xml.includes(`<guid isPermaLink="true">${url}</guid>`));
        assert.ok(xml.includes("<description>چکیده &amp; توضیح</description>"));
        assert.ok(xml.includes("<pubDate>Fri, 20 Nov 2026 10:00:00 GMT</pubDate>"));
        assert.ok(xml.includes("<dc:creator>سارا</dc:creator>"));
        assert.ok(xml.includes("<category>راهنما</category><category>موبایل</category>"));
        assert.ok(xml.includes('<enclosure url="https://cdn/cover.webp" type="image/webp" length="0"/>'));
        assert.ok(!xml.includes("content:encoded"), "a summary feed: never the body");
        assert.equal(xml.match(/<item>/g)?.length, 2);
    });

    it("leaves out what a post does not have", () => {
        const second = xml.slice(xml.lastIndexOf("<item>"));
        assert.ok(!second.includes("<description>"));
        assert.ok(!second.includes("<enclosure"));
    });

    it("credits the shop, never a login handle, when the author has no public name", () => {
        const second = xml.slice(xml.lastIndexOf("<item>"));
        assert.ok(second.includes("<dc:creator>ولتا &amp; شرکا</dc:creator>"));
        const handle = feedXml({ ...feed, items: [{ ...feed.items[0]!, author_name: "admin" }] }, { title: "مجله" });
        assert.ok(!handle.includes("<dc:creator>admin</dc:creator>"));
        assert.ok(handle.includes("<dc:creator>ولتا &amp; شرکا</dc:creator>"));
    });

    it("answers an empty channel for a shop without posts", () => {
        const empty = feedXml({ ...feed, items: [] }, { title: "مجله" });
        assert.ok(!empty.includes("<item>"));
        assert.ok(!empty.includes("<lastBuildDate>"));
    });
});
