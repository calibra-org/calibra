import type { PostBlock } from "@raayti/composer/post";
import type { LinkValue } from "@raayti/links";

import type { DemoPicture } from "#services/dev_demo_shop/posts_content/blocks";

/**
 * **LOCAL DEVELOPMENT ONLY.** The shape of the demo blog content (`dev:demo-posts`): categories,
 * tags and posts identified by fixed slugs, with bodies built from the shop's own catalog through
 * {@link DemoPostKit}.
 */

/** What a demo post draws products and pictures from (matched against product and category names). */
export const DEMO_TOPICS = [
    "phone",
    "iphone",
    "samsung",
    "charger",
    "powerbank",
    "headphone",
    "laptop",
    "gaming",
    "watch",
] as const;
export type DemoTopic = (typeof DEMO_TOPICS)[number];

/** A demo blog category (a parent is listed before its children). */
export interface DemoCategorySpec {
    slug: string;
    name: string;
    parent?: string;
    description: string;
}

/** A demo tag. */
export interface DemoTagSpec {
    slug: string;
    name: string;
}

/** One exact product of the shop, with every photo it has (in gallery order). */
export interface DemoProduct {
    id: number;
    name: string;
    photos: DemoPicture[];
}

/**
 * An article photo from one of the magazines the posts credit, imported into the shop's media
 * library by URL. `caption` is a short Persian description of what it shows; the credit is appended.
 */
export interface EditorialImage {
    /** The image file (HTTPS, answered with an image type). */
    url: string;
    /** The article it was published in. */
    article: string;
    /** The magazine, as the caption credits it. */
    credit: "زومیت" | "زومجی" | "دیجیاتو" | "دیجی‌کالا مگ";
    alt: string;
    caption: string;
}

/**
 * Where a post's cover comes from: the `editorial` photo when it was imported, else the `photo`-th
 * picture (default the first) of the product the `find` pattern names, else the first photo of
 * `topic` the shop has. Covers never repeat across posts.
 */
export interface DemoCover {
    find: string;
    photo?: number;
    topic?: DemoTopic;
    editorial?: EditorialImage;
}

/** The shop's own catalog, read once, as the content needs it. Every lookup may come back short or empty. */
export interface DemoPostKit {
    /**
     * The product whose Persian name matches `pattern` (a case-insensitive regex), preferring one in
     * stock, then the most reviewed, then the cheapest; `null` when the shop does not sell it.
     */
    find(pattern: string): DemoProduct | null;
    /** Up to `count` products whose Persian names match, in the order {@link find} prefers. */
    matching(pattern: string, count: number): DemoProduct[];
    /** The imported picture of an editorial photo (`null` when it could not be imported). */
    editorial(image: EditorialImage): DemoPicture | null;
    /** Up to `count` product ids of a topic, skipping the first `skip`. */
    products(topic: DemoTopic, count: number, skip?: number): number[];
    /** The main photo of the topic's `index`-th product. */
    picture(topic: DemoTopic, index?: number): DemoPicture | null;
    /** Main photos of the topic's first `count` products. */
    pictures(topic: DemoTopic, count: number): DemoPicture[];
    /** A link to the product category that matches the topic (a search for `fallbackQuery` without one). */
    categoryLink(topic: DemoTopic, fallbackQuery: string): LinkValue;
    /** A link to a product. */
    product(id: number | undefined): LinkValue | null;
    /** A link to another demo post (`null` until it exists). */
    post(slug: string): LinkValue | null;
    /** A link to a demo blog category's archive. */
    postCategory(slug: string): LinkValue | null;
    /** A public collection for the collection-sourced grid (the demo merchandising ones first). */
    collectionId: number | null;
}

/** One demo post. */
export interface DemoPostSpec {
    slug: string;
    title: string;
    excerpt: string;
    seoTitle?: string;
    seoDescription: string;
    focusKeyword?: string;
    /** Blog category slugs; the first is the primary one. */
    categories: string[];
    tags: string[];
    author: "owner" | "staff";
    /** `published` posts are backdated `days` days; a `scheduled` one goes live `days` days ahead; a `draft` is never published. */
    state: "published" | "scheduled" | "draft";
    days: number;
    pinned?: boolean;
    /**
     * `shop`: the published versions keep a login handle as their author name (as a post published
     * before its author set a display name would), so the storefront shows the shop's byline instead.
     */
    byline?: "shop";
    /** Where the cover photo comes from; `null` publishes the post without a cover. */
    cover: DemoCover | null;
    body(kit: DemoPostKit): PostBlock[];
    /** The first published version of a post that shows a history (published, then updated). */
    earlier?(kit: DemoPostKit): PostBlock[];
}

/** Everything one shop's demo blog is made of. */
export interface DemoBlog {
    categories: DemoCategorySpec[];
    tags: DemoTagSpec[];
    posts: DemoPostSpec[];
    editorial: readonly EditorialImage[];
    /** Slugs it used to carry; their posts are deleted on every run. */
    retired: readonly string[];
}
