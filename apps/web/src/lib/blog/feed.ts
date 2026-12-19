import type { StorefrontSchemas } from "@raayti/sdk";

import { absolute, xml } from "#/lib/content-page/seo";

import { publicByline } from "./author";
import { BLOG_FEED_PATH, blogPath, postPath } from "./seo";

type Feed = StorefrontSchemas["schemas"]["StorefrontPostFeed"];

/**
 * The blog's RSS 2.0 feed (blog spec §7.5), pure: a summary feed (each item's excerpt, never the
 * body), Persian only in v1. `atom:link rel="self"` names the feed, the cover rides as an
 * `enclosure` (its MIME type, `length="0"` since the size is not known), the public byline as
 * `dc:creator` (the author's name, or the shop's for a handle; {@link publicByline}),
 * every category as `category`. Dates are RFC 822; every text goes through XML escaping.
 */
export function feedXml(feed: Feed, labels: { title: string }): string {
    const base = feed.base_url;
    const link = absolute(base, blogPath(1, "fa"));
    const title = `${feed.shop.name} – ${labels.title}`;
    const newest = feed.items.reduce<string | null>((latest, item) => {
        const date = item.content_updated_at ?? item.published_at;
        return latest === null || date > latest ? date : latest;
    }, null);
    const channel = [
        `<title>${xml(title)}</title>`,
        `<link>${xml(link)}</link>`,
        `<description>${xml(feed.shop.description?.trim() || title)}</description>`,
        "<language>fa</language>",
        `<atom:link href="${xml(absolute(base, BLOG_FEED_PATH))}" rel="self" type="application/rss+xml"/>`,
        ...(newest ? [`<lastBuildDate>${rfc822(newest)}</lastBuildDate>`] : []),
        ...(feed.shop.logo_url
            ? [`<image><url>${xml(feed.shop.logo_url)}</url><title>${xml(title)}</title><link>${xml(link)}</link></image>`]
            : []),
        ...feed.items.map((item) => {
            const url = absolute(base, postPath(item.slug, "fa"));
            const parts = [
                `<title>${xml(item.title)}</title>`,
                `<link>${xml(url)}</link>`,
                `<guid isPermaLink="true">${xml(url)}</guid>`,
                ...(item.excerpt ? [`<description>${xml(item.excerpt)}</description>`] : []),
                `<pubDate>${rfc822(item.published_at)}</pubDate>`,
                `<dc:creator>${xml(publicByline(item.author_name, feed.shop.name).name)}</dc:creator>`,
                ...item.categories.map((name) => `<category>${xml(name)}</category>`),
                ...(item.cover_url
                    ? [`<enclosure url="${xml(item.cover_url)}" type="${xml(item.cover_mime ?? "image/jpeg")}" length="0"/>`]
                    : []),
            ];
            return `<item>${parts.join("")}</item>`;
        }),
    ];
    return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">\n<channel>\n${channel.join("\n")}\n</channel>\n</rss>\n`;
}

/** An ISO instant as an RFC 822 date (`Mon, 14 Dec 2026 10:00:00 GMT`). */
export function rfc822(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? "" : date.toUTCString();
}
