import cache from "@adonisjs/cache/services/main";
import {
    postCollectionIds,
    type PostDocument,
    postExcerpt,
    postLinks,
    postMediaIds,
    postReadingMinutes,
    postWordCount,
} from "@raayti/composer/post";
import { type LinkRef, linkRef } from "@raayti/links";
import { DateTime } from "luxon";

import ShopPost from "#models/shop_post";
import type ShopPostCategory from "#models/shop_post_category";
import ShopPostCategorySlug from "#models/shop_post_category_slug";
import ShopPostSlug from "#models/shop_post_slug";
import ShopPostTag from "#models/shop_post_tag";
import type ShopPostTranslation from "#models/shop_post_translation";
import ShopPostVersion from "#models/shop_post_version";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { type ResolvedRefs, resolveRefs } from "#services/composer/ref_resolver";
import { shopIdentity, storefrontUrlFor } from "#services/messaging/shop_urls";
import { publicAuthorNames, relatedOf } from "#services/posts/post_service";
import { categoryTranslation, loadCategories, tagTranslation } from "#services/posts/post_taxonomy_service";
import { loadTenantBranding } from "#services/storefront_branding_service";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * What shoppers read of the blog (blog spec §3.6, §3.7). Every read is cached per shop (and per
 * locale where text is localized) with tags that let a write bust only what it changed:
 *
 * - the **index** (`storefrontPostIndex`): live posts' current slugs and old-slug redirects, every
 *   category and the tags that have live posts, each with its archive's page count at the fixed page
 *   size, so the storefront proxy resolves `/blog/...` exactly and 404s past-the-end pages before
 *   any cache entry is made;
 * - a **list** page (`storefrontPosts` + `storefrontPostRefs`, + `storefrontPostTaxonomy` when
 *   filtered): {@link POSTS_PAGE_SIZE} cards; a page past the end is `null` (never cached);
 * - one **post** (`storefrontPost(id)` + `storefrontPostRefs` + `storefrontPosts`): the live
 *   version's body with its refs resolved (links to targets shoppers cannot open are left out), its
 *   meta, taxonomy and the prev / next / related cards;
 * - the **taxonomy** (`storefrontPostTaxonomy` + `storefrontPosts`, the counts move with posts): the
 *   category tree, one category, one tag;
 * - the **sitemap** (`storefrontSitemap`) and the **feed** (`storefrontPosts`, Persian only).
 *
 * A post is live iff `visible`, published once and not trashed; its public title is the live
 * version's. Public payloads are built field by field (an allowlist): drafts, hashes, schedules and
 * actors never leave. Category counts include the posts of subcategories (a parent's archive lists
 * them too).
 */

const TTL = "30m";
const GRACE = "24h";

/** Cards per list page (fixed: no `per_page`, so the cache key space stays bounded). */
export const POSTS_PAGE_SIZE = 12;

/** Items in the RSS feed. */
export const POSTS_FEED_SIZE = 30;

/** Related cards under a post. */
export const POSTS_RELATED_SIZE = 3;

/** A tag needs this many live posts to be listed in the sitemap (thin archives stay out). */
export const SITEMAP_TAG_MIN_POSTS = 2;

type Locale = "fa" | "en";

const tenant = () => String(currentTenantId());

/** How many list pages `count` posts fill (an empty archive still has its first page). */
export function pagesFor(count: number): number {
    return Math.max(1, Math.ceil(count / POSTS_PAGE_SIZE));
}

const localeOf = (locale: string): Locale => (locale === "en" ? "en" : "fa");

const iso = (value: DateTime | null | undefined): string | null => (value ? value.toUTC().toISO() : null);

/** A live archive in the index: its id and how many list pages it has. */
export interface StorefrontPostArchive {
    id: number;
    pages: number;
}

export interface StorefrontPostIndex {
    /** Current slug → post id. */
    posts: Record<string, number>;
    /** Old slug → post id (live posts only). */
    redirects: Record<string, number>;
    /** Every category: current slug → id and page count. */
    categories: Record<string, StorefrontPostArchive>;
    /** Old category slug → category id. */
    category_redirects: Record<string, number>;
    /** Tags with at least one live post: slug → id and page count. */
    tags: Record<string, StorefrontPostArchive>;
    /** Pages of the blog index (`/blog`, `/blog/page/{n}`). */
    blog_pages: number;
}

/** The rows {@link buildPostIndex} needs (the size test feeds it a worst case directly). */
export interface PostIndexInput {
    posts: Array<{ id: number; slug: string }>;
    postSlugs: Array<{ postId: number; slug: string }>;
    categories: Array<{ id: number; slug: string; parentId: number | null }>;
    categorySlugs: Array<{ categoryId: number; slug: string }>;
    tags: Array<{ id: number; slug: string }>;
    /** Category links of live posts. */
    categoryLinks: Array<{ postId: number; categoryId: number }>;
    /** Tag links of live posts. */
    tagLinks: Array<{ postId: number; tagId: number }>;
}

/**
 * The live posts of each category, its subcategories' included (a parent's archive lists them):
 * category id → post ids.
 */
export function categoryPostSets(
    categories: ReadonlyArray<{ id: number; parentId: number | null }>,
    links: ReadonlyArray<{ postId: number; categoryId: number }>,
): Map<number, Set<number>> {
    const direct = new Map<number, Set<number>>(categories.map((row) => [row.id, new Set<number>()]));
    for (const link of links) direct.get(link.categoryId)?.add(link.postId);
    const children = new Map<number, number[]>();
    for (const row of categories) {
        if (row.parentId === null) continue;
        children.set(row.parentId, [...(children.get(row.parentId) ?? []), row.id]);
    }
    const out = new Map<number, Set<number>>();
    const collect = (id: number, seen: Set<number>): Set<number> => {
        const done = out.get(id);
        if (done) return done;
        const set = new Set(direct.get(id) ?? []);
        seen.add(id);
        for (const child of children.get(id) ?? []) {
            if (seen.has(child)) continue;
            for (const postId of collect(child, seen)) set.add(postId);
        }
        out.set(id, set);
        return set;
    };
    for (const row of categories) collect(row.id, new Set());
    return out;
}

/** The category and its subcategories' ids (the archive's filter). */
export function categoryWithDescendants(
    categories: ReadonlyArray<{ id: number; parentId: number | null }>,
    id: number,
): number[] {
    const out = [id];
    const seen = new Set(out);
    for (let index = 0; index < out.length; index += 1) {
        for (const row of categories) {
            if (row.parentId === out[index] && !seen.has(row.id)) {
                seen.add(row.id);
                out.push(row.id);
            }
        }
    }
    return out;
}

/** Builds the index payload from its rows (pure). */
export function buildPostIndex(input: PostIndexInput): StorefrontPostIndex {
    const posts: Record<string, number> = {};
    const current = new Set<string>();
    for (const post of input.posts) {
        posts[post.slug] = post.id;
        current.add(post.slug);
    }
    const live = new Set(input.posts.map((post) => post.id));
    const redirects: Record<string, number> = {};
    for (const row of input.postSlugs) {
        if (live.has(row.postId) && !current.has(row.slug)) redirects[row.slug] = row.postId;
    }
    const sets = categoryPostSets(input.categories, input.categoryLinks);
    const categories: Record<string, StorefrontPostArchive> = {};
    const categorySlugs = new Set<string>();
    for (const row of input.categories) {
        categories[row.slug] = { id: row.id, pages: pagesFor(sets.get(row.id)?.size ?? 0) };
        categorySlugs.add(row.slug);
    }
    const categoryIds = new Set(input.categories.map((row) => row.id));
    const categoryRedirects: Record<string, number> = {};
    for (const row of input.categorySlugs) {
        if (categoryIds.has(row.categoryId) && !categorySlugs.has(row.slug)) categoryRedirects[row.slug] = row.categoryId;
    }
    const tagCounts = new Map<number, Set<number>>();
    for (const link of input.tagLinks) {
        let set = tagCounts.get(link.tagId);
        if (!set) {
            set = new Set();
            tagCounts.set(link.tagId, set);
        }
        set.add(link.postId);
    }
    const tags: Record<string, StorefrontPostArchive> = {};
    for (const row of input.tags) {
        const count = tagCounts.get(row.id)?.size ?? 0;
        if (count > 0) tags[row.slug] = { id: row.id, pages: pagesFor(count) };
    }
    return {
        posts,
        redirects,
        categories,
        category_redirects: categoryRedirects,
        tags,
        blog_pages: pagesFor(input.posts.length),
    };
}

/** Live posts of this shop: visible, published once, not trashed. */
function liveQuery() {
    return ShopPost.query()
        .where("shop_posts.tenant_id", tenant())
        .where("shop_posts.visible", true)
        .whereNotNull("shop_posts.published_version_id")
        .whereNull("shop_posts.deleted_at");
}

/** `(post, category)` and `(post, tag)` links of live posts. */
async function liveLinks(): Promise<{
    categoryLinks: Array<{ postId: number; categoryId: number }>;
    tagLinks: Array<{ postId: number; tagId: number }>;
}> {
    const trx = currentTrx();
    const live = (table: string, column: string) =>
        trx
            .from(`${table} as l`)
            .join("shop_posts as p", (join) => join.on("p.id", "l.post_id").andOn("p.tenant_id", "l.tenant_id"))
            .where("l.tenant_id", tenant())
            .where("p.visible", true)
            .whereNotNull("p.published_version_id")
            .whereNull("p.deleted_at")
            .select("l.post_id", `l.${column}`);
    const categories = (await live("shop_post_category_links", "category_id")) as Array<{
        post_id: number | string;
        category_id: number | string;
    }>;
    const tags = (await live("shop_post_tag_links", "tag_id")) as Array<{ post_id: number | string; tag_id: number | string }>;
    return {
        categoryLinks: categories.map((row) => ({ postId: Number(row.post_id), categoryId: Number(row.category_id) })),
        tagLinks: tags.map((row) => ({ postId: Number(row.post_id), tagId: Number(row.tag_id) })),
    };
}

async function indexUncached(): Promise<StorefrontPostIndex> {
    const posts = await liveQuery().select("id", "slug").orderBy("id", "asc");
    const categories = (await currentTrx()
        .from("shop_post_categories")
        .where("tenant_id", tenant())
        .select("id", "slug", "parent_id")) as Array<{ id: number | string; slug: string; parent_id: number | string | null }>;
    const tags = await ShopPostTag.query().where("tenant_id", tenant()).select("id", "slug");
    const links = await liveLinks();
    const postIds = posts.map((post) => String(post.id));
    const categoryIds = categories.map((row) => String(row.id));
    const postSlugs =
        postIds.length > 0
            ? await ShopPostSlug.query().where("tenant_id", tenant()).whereIn("post_id", postIds).select("post_id", "slug")
            : [];
    const categorySlugs =
        categoryIds.length > 0
            ? await ShopPostCategorySlug.query()
                  .where("tenant_id", tenant())
                  .whereIn("category_id", categoryIds)
                  .select("category_id", "slug")
            : [];
    return buildPostIndex({
        posts: posts.map((post) => ({ id: Number(post.id), slug: post.slug })),
        postSlugs: postSlugs.map((row) => ({ postId: Number(row.postId), slug: row.slug })),
        categories: categories.map((row) => ({
            id: Number(row.id),
            slug: row.slug,
            parentId: row.parent_id === null ? null : Number(row.parent_id),
        })),
        categorySlugs: categorySlugs.map((row) => ({ categoryId: Number(row.categoryId), slug: row.slug })),
        tags: tags.map((row) => ({ id: Number(row.id), slug: row.slug })),
        ...links,
    });
}

/** The blog index (cached; locale-free). */
export async function loadPostIndex(): Promise<StorefrontPostIndex> {
    const tenantId = currentTenantId();
    return cache.getOrSet({
        key: CacheKeys.storefront.postIndex(tenantId),
        ttl: TTL,
        grace: GRACE,
        tags: [CacheTags.storefrontPostIndex(tenantId)],
        factory: () => indexUncached(),
    });
}

/** A media row as cards and headers show it (`null` when gone). */
export interface StorefrontPostImage {
    media_id: number;
    url: string;
    width: number | null;
    height: number | null;
    mime: string | null;
    alt: string | null;
}

/** A category or tag as a post or card names it. */
export interface StorefrontPostTermRef {
    id: number;
    slug: string;
    name: string;
}

/** One post in a list (`StorefrontPostCard`), its text in the request locale. */
export interface StorefrontPostCard {
    id: number;
    slug: string;
    title: string;
    excerpt: string;
    has_en: boolean;
    cover: StorefrontPostImage | null;
    primary_category: StorefrontPostTermRef | null;
    author_name: string | null;
    reading_minutes: number;
    pinned: boolean;
    published_at: string;
    content_updated_at: string | null;
    /** Public comments (approved, under an approved thread). */
    comment_count: number;
}

/** A live post's full public payload (`StorefrontPost`), its text in the request locale. */
export interface StorefrontPostPayload extends Omit<StorefrontPostCard, "pinned"> {
    seo: { title: string | null; description: string | null };
    noindex: boolean;
    og_image: { media_id: number } | null;
    word_count: number;
    /** Whether the post takes new comments (its approved ones stay readable either way). */
    comments_enabled: boolean;
    categories: StorefrontPostTermRef[];
    tags: StorefrontPostTermRef[];
    document: PostDocument;
    refs: ResolvedRefs;
    prev: StorefrontPostCard | null;
    next: StorefrontPostCard | null;
    related: StorefrontPostCard[];
}

/** The version columns a card reads (never the document). */
const CARD_VERSION_COLUMNS = [
    "id",
    "post_id",
    "title_fa",
    "title_en",
    "author_name",
    "has_en",
    "reading_minutes",
    "word_count",
    "excerpt_auto_fa",
    "excerpt_auto_en",
] as const;

/** The public text of a post's live version (or, for a preview, of its draft). */
interface PostFace {
    titleFa: string;
    titleEn: string | null;
    hasEn: boolean;
    authorName: string | null;
    readingMinutes: number;
    wordCount: number;
    excerptAutoFa: string | null;
    excerptAutoEn: string | null;
}

function faceOfVersion(version: ShopPostVersion): PostFace {
    return {
        titleFa: version.titleFa ?? "",
        titleEn: version.titleEn,
        hasEn: version.hasEn && Boolean(version.titleEn?.trim()),
        authorName: version.authorName,
        readingMinutes: version.readingMinutes,
        wordCount: version.wordCount,
        excerptAutoFa: version.excerptAutoFa,
        excerptAutoEn: version.excerptAutoEn,
    };
}

function translationOf(post: ShopPost, locale: Locale): ShopPostTranslation | undefined {
    return (post.translations as ShopPostTranslation[] | undefined)?.find((row) => row.locale === locale);
}

/** A non-empty trimmed string, else `null`. */
const text = (value: string | null | undefined): string | null => (value && value.trim() !== "" ? value.trim() : null);

/** The locale shoppers get text in: English only where the post has an English version. */
function textLocale(face: PostFace, locale: Locale): Locale {
    return locale === "en" && face.hasEn ? "en" : "fa";
}

function titleIn(face: PostFace, locale: Locale): string {
    return textLocale(face, locale) === "en" ? face.titleEn!.trim() : face.titleFa;
}

/** Manual excerpt in the locale, else the automatic one, else the Persian ones. */
function excerptIn(post: ShopPost, face: PostFace, locale: Locale): string {
    const target = textLocale(face, locale);
    const candidates =
        target === "en"
            ? [translationOf(post, "en")?.excerpt, face.excerptAutoEn, translationOf(post, "fa")?.excerpt, face.excerptAutoFa]
            : [translationOf(post, "fa")?.excerpt, face.excerptAutoFa];
    for (const candidate of candidates) {
        const value = text(candidate);
        if (value !== null) return value;
    }
    return "";
}

function categoryName(category: ShopPostCategory, locale: Locale): string {
    const en = locale === "en" ? text(categoryTranslation(category, "en")?.name) : null;
    return en ?? categoryTranslation(category, "fa")?.name ?? category.slug;
}

function tagName(tag: ShopPostTag, locale: Locale): string {
    const en = locale === "en" ? text(tagTranslation(tag, "en")?.name) : null;
    return en ?? tagTranslation(tag, "fa")?.name ?? tag.slug;
}

function categoryRef(category: ShopPostCategory, locale: Locale): StorefrontPostTermRef {
    return { id: Number(category.id), slug: category.slug, name: categoryName(category, locale) };
}

function imageOf(id: bigint | number | null, alt: string | null, media: ResolvedRefs["media"]): StorefrontPostImage | null {
    if (id === null) return null;
    const row = media[String(id)];
    if (!row) return null;
    return { media_id: Number(id), url: row.url, width: row.width, height: row.height, mime: row.mime, alt: text(alt) };
}

/** Cards of `posts` (translations and the live version summary preloaded) in `locale`, in the given order. */
async function toCards(
    posts: ShopPost[],
    locale: Locale,
    categories: Map<number, ShopPostCategory>,
): Promise<StorefrontPostCard[]> {
    const coverIds = posts.map((post) => post.coverMediaId).filter((id): id is bigint | number => id !== null);
    const { media } = await resolveRefs({ media: [...new Set(coverIds.map(Number))], collections: [], categories: [] }, locale);
    const cards: StorefrontPostCard[] = [];
    for (const post of posts) {
        const version = post.publishedVersion as ShopPostVersion | null | undefined;
        if (!version) continue;
        const face = faceOfVersion(version);
        const target = textLocale(face, locale);
        const primary = post.primaryCategoryId === null ? undefined : categories.get(Number(post.primaryCategoryId));
        cards.push({
            id: Number(post.id),
            slug: post.slug,
            title: titleIn(face, locale),
            excerpt: excerptIn(post, face, locale),
            has_en: face.hasEn,
            cover: imageOf(
                post.coverMediaId,
                translationOf(post, target)?.coverAlt ?? translationOf(post, "fa")?.coverAlt ?? null,
                media,
            ),
            primary_category: primary ? categoryRef(primary, locale) : null,
            author_name: text(face.authorName),
            reading_minutes: face.readingMinutes,
            pinned: post.pinned,
            published_at: iso(post.publishedAt ?? version.createdAt)!,
            content_updated_at: iso(post.contentUpdatedAt),
            comment_count: post.commentsCount,
        });
    }
    return cards;
}

/** Live posts as cards, with what they need preloaded. */
async function liveCards(
    query: ReturnType<typeof liveQuery>,
    locale: Locale,
    categories: Map<number, ShopPostCategory>,
): Promise<StorefrontPostCard[]> {
    const rows = await query
        .preload("translations")
        .preload("publishedVersion", (version) => version.select(...CARD_VERSION_COLUMNS));
    return toCards(rows, locale, categories);
}

async function categoryMap(): Promise<{ rows: ShopPostCategory[]; byId: Map<number, ShopPostCategory> }> {
    const rows = await loadCategories();
    return { rows, byId: new Map(rows.map((row) => [Number(row.id), row])) };
}

/** A public list query, already checked against the index (`category` / `tag` exist, one filter at most). */
export interface PostListQuery {
    page: number;
    category?: number;
    tag?: number;
    pinned?: true;
}

export interface StorefrontPostList {
    data: StorefrontPostCard[];
    meta: { page: number; per_page: number; total: number; last_page: number };
}

/** Newest first (`published_at desc, id desc`), or the pin order for the pinned list. */
function ordered(query: ReturnType<typeof liveQuery>, pinned: boolean) {
    if (pinned) return query.orderBy("shop_posts.pin_position", "asc").orderBy("shop_posts.id", "asc");
    return query.orderBy("shop_posts.published_at", "desc").orderBy("shop_posts.id", "desc");
}

async function listUncached(query: PostListQuery, locale: Locale): Promise<StorefrontPostList | null> {
    const { rows, byId } = await categoryMap();
    const filtered = () => {
        const base = liveQuery();
        if (query.pinned) base.where("shop_posts.pinned", true);
        if (query.category !== undefined) {
            const ids = categoryWithDescendants(
                rows.map((row) => ({ id: Number(row.id), parentId: row.parentId === null ? null : Number(row.parentId) })),
                query.category,
            );
            base.whereExists((sub) =>
                sub
                    .from("shop_post_category_links as c")
                    .whereColumn("c.post_id", "shop_posts.id")
                    .whereColumn("c.tenant_id", "shop_posts.tenant_id")
                    .whereIn("c.category_id", ids),
            );
        }
        if (query.tag !== undefined) {
            base.whereExists((sub) =>
                sub
                    .from("shop_post_tag_links as g")
                    .whereColumn("g.post_id", "shop_posts.id")
                    .whereColumn("g.tenant_id", "shop_posts.tenant_id")
                    .where("g.tag_id", query.tag!),
            );
        }
        return base;
    };
    const counted = await filtered().count("* as total").first();
    const total = Number(counted?.$extras.total ?? 0);
    const lastPage = pagesFor(total);
    if (query.page > lastPage) return null;
    const page = ordered(filtered(), query.pinned === true)
        .limit(POSTS_PAGE_SIZE)
        .offset((query.page - 1) * POSTS_PAGE_SIZE);
    return {
        data: await liveCards(page, locale, byId),
        meta: { page: query.page, per_page: POSTS_PAGE_SIZE, total, last_page: lastPage },
    };
}

/** One page of a public list in `locale`, or `null` past the end (never cached). */
export async function loadPostList(query: PostListQuery, locale: string): Promise<StorefrontPostList | null> {
    const tenantId = currentTenantId();
    const lang = localeOf(locale);
    const tags = [CacheTags.storefrontPosts(tenantId), CacheTags.storefrontPostRefs(tenantId)];
    if (query.category !== undefined || query.tag !== undefined) tags.push(CacheTags.storefrontPostTaxonomy(tenantId));
    const value = await cache.getOrSet({
        key: CacheKeys.storefront.postList(
            tenantId,
            { page: query.page, category: query.category, tag: query.tag, pinned: query.pinned },
            lang,
        ),
        ttl: TTL,
        grace: GRACE,
        tags,
        factory: async (ctx) => (await listUncached(query, lang)) ?? ctx.skip(),
    });
    return value ?? null;
}

/**
 * Cards for prev (older), next (newer) and related posts of `post` (live ones only, never itself).
 * Related: the editor's manual picks first, in their order, then the automatic rule fills the rest.
 */
async function neighbours(
    post: ShopPost,
    locale: Locale,
    categories: Map<number, ShopPostCategory>,
    tagIds: number[],
): Promise<Pick<StorefrontPostPayload, "prev" | "next" | "related">> {
    const id = Number(post.id);
    const at = post.publishedAt;
    let prev: StorefrontPostCard | null = null;
    let next: StorefrontPostCard | null = null;
    if (at !== null) {
        const when = at.toUTC().toISO()!;
        const [older] = await liveCards(
            liveQuery()
                .whereRaw("(shop_posts.published_at, shop_posts.id) < (?::timestamptz, ?)", [when, id])
                .orderBy("shop_posts.published_at", "desc")
                .orderBy("shop_posts.id", "desc")
                .limit(1),
            locale,
            categories,
        );
        const [newer] = await liveCards(
            liveQuery()
                .whereRaw("(shop_posts.published_at, shop_posts.id) > (?::timestamptz, ?)", [when, id])
                .orderBy("shop_posts.published_at", "asc")
                .orderBy("shop_posts.id", "asc")
                .limit(1),
            locale,
            categories,
        );
        prev = older ?? null;
        next = newer ?? null;
    }
    const picked: number[] = [];
    const take = async (query: ReturnType<typeof liveQuery>) => {
        if (picked.length >= POSTS_RELATED_SIZE) return;
        const rows = (await query
            .where("shop_posts.id", "<>", id)
            .whereNotIn("shop_posts.id", picked.length > 0 ? picked : [0])
            .limit(POSTS_RELATED_SIZE - picked.length)
            .select("shop_posts.id")) as ShopPost[];
        for (const row of rows) picked.push(Number(row.id));
    };
    const manual = (await relatedOf([id])).get(id) ?? [];
    if (manual.length > 0) {
        const live = (await liveQuery().whereIn("shop_posts.id", manual).select("shop_posts.id")) as ShopPost[];
        const liveIds = new Set(live.map((row) => Number(row.id)));
        for (const manualId of manual) {
            if (picked.length < POSTS_RELATED_SIZE && liveIds.has(manualId)) picked.push(manualId);
        }
    }
    if (post.primaryCategoryId !== null) {
        await take(
            ordered(
                liveQuery().whereExists((sub) =>
                    sub
                        .from("shop_post_category_links as c")
                        .whereColumn("c.post_id", "shop_posts.id")
                        .whereColumn("c.tenant_id", "shop_posts.tenant_id")
                        .where("c.category_id", String(post.primaryCategoryId)),
                ),
                false,
            ),
        );
    }
    if (tagIds.length > 0) {
        await take(
            liveQuery()
                .joinRaw(
                    "join (select g.post_id, count(*) as shared from shop_post_tag_links g where g.tenant_id = ? and g.tag_id = any(?) group by g.post_id) as s on s.post_id = shop_posts.id",
                    [tenant(), tagIds],
                )
                .orderBy("s.shared", "desc")
                .orderBy("shop_posts.published_at", "desc")
                .orderBy("shop_posts.id", "desc"),
        );
    }
    await take(ordered(liveQuery(), false));
    let related: StorefrontPostCard[] = [];
    if (picked.length > 0) {
        const cards = await liveCards(liveQuery().whereIn("shop_posts.id", picked), locale, categories);
        const byId = new Map(cards.map((card) => [card.id, card]));
        related = picked.map((pickedId) => byId.get(pickedId)).filter((card): card is StorefrontPostCard => Boolean(card));
    }
    return { prev, next, related };
}

/** The post's categories (primary first, then tree order) and tags (by name) in `locale`. */
async function termsOf(
    post: ShopPost,
    locale: Locale,
    categories: { rows: ShopPostCategory[]; byId: Map<number, ShopPostCategory> },
): Promise<{ categories: StorefrontPostTermRef[]; tags: StorefrontPostTermRef[]; tagIds: number[] }> {
    const trx = currentTrx();
    const categoryRows = (await trx
        .from("shop_post_category_links")
        .where("tenant_id", tenant())
        .where("post_id", String(post.id))
        .select("category_id")) as Array<{ category_id: number | string }>;
    const tagRows = (await trx
        .from("shop_post_tag_links")
        .where("tenant_id", tenant())
        .where("post_id", String(post.id))
        .select("tag_id")) as Array<{ tag_id: number | string }>;
    const linked = new Set(categoryRows.map((row) => Number(row.category_id)));
    const primary = post.primaryCategoryId === null ? null : Number(post.primaryCategoryId);
    const orderedCategories = [
        ...(primary !== null && linked.has(primary) ? [primary] : []),
        ...categories.rows.map((row) => Number(row.id)).filter((id) => id !== primary && linked.has(id)),
    ];
    const tagIds = tagRows.map((row) => Number(row.tag_id));
    const tags =
        tagIds.length > 0
            ? await ShopPostTag.query().where("tenant_id", tenant()).whereIn("id", tagIds).preload("translations")
            : [];
    return {
        categories: orderedCategories
            .map((id) => categories.byId.get(id))
            .filter((row): row is ShopPostCategory => Boolean(row))
            .map((row) => categoryRef(row, locale)),
        tags: tags
            .map((tag) => ({ id: Number(tag.id), slug: tag.slug, name: tagName(tag, locale) }))
            .sort((a, b) => a.name.localeCompare(b.name, locale) || a.id - b.id),
        tagIds,
    };
}

/** Builds a post's payload from `document` and `face` (the live version's, or the draft's for a preview). */
async function buildPostPayload(
    post: ShopPost,
    document: PostDocument,
    face: PostFace,
    locale: Locale,
): Promise<StorefrontPostPayload> {
    const categories = await categoryMap();
    const terms = await termsOf(post, locale, categories);
    const target = textLocale(face, locale);
    const links = new Map<string, LinkRef>();
    for (const value of postLinks(document)) {
        const ref = linkRef(value);
        if (ref) links.set(`${ref.kind}:${ref.id}`, ref);
    }
    const media = new Set(postMediaIds(document));
    if (post.coverMediaId !== null) media.add(Number(post.coverMediaId));
    if (post.ogImageId !== null) media.add(Number(post.ogImageId));
    const refs = await resolveRefs(
        { media: [...media], collections: postCollectionIds(document), categories: [], links: [...links.values()] },
        locale,
        { publicOnly: true },
    );
    const primary = post.primaryCategoryId === null ? undefined : categories.byId.get(Number(post.primaryCategoryId));
    const translation = translationOf(post, target);
    const fa = translationOf(post, "fa");
    const around = await neighbours(post, locale, categories.byId, terms.tagIds);
    return {
        id: Number(post.id),
        slug: post.slug,
        title: titleIn(face, locale),
        excerpt: excerptIn(post, face, locale),
        has_en: face.hasEn,
        cover: imageOf(post.coverMediaId, translation?.coverAlt ?? fa?.coverAlt ?? null, refs.media),
        primary_category: primary ? categoryRef(primary, locale) : null,
        author_name: text(face.authorName),
        reading_minutes: face.readingMinutes,
        published_at: iso(post.publishedAt) ?? DateTime.utc().toISO()!,
        content_updated_at: iso(post.contentUpdatedAt),
        comment_count: post.commentsCount,
        comments_enabled: post.commentsEnabled,
        seo: { title: text(translation?.seoTitle), description: text(translation?.seoDescription) },
        noindex: post.noindex,
        og_image: post.ogImageId !== null && refs.media[String(post.ogImageId)] ? { media_id: Number(post.ogImageId) } : null,
        word_count: face.wordCount,
        categories: terms.categories,
        tags: terms.tags,
        document,
        refs,
        ...around,
    };
}

async function postUncached(id: number, locale: Locale): Promise<StorefrontPostPayload | null> {
    const post = await liveQuery().where("shop_posts.id", id).preload("translations").first();
    if (!post) return null;
    const version = await ShopPostVersion.query()
        .where("id", String(post.publishedVersionId))
        .where("post_id", String(post.id))
        .where("tenant_id", tenant())
        .first();
    if (!version) return null;
    return buildPostPayload(post, version.document, faceOfVersion(version), locale);
}

/**
 * A live post's payload in `locale`, or `null` (never cached: the controller checks the cached
 * index first, so an unknown id costs no post query).
 */
export async function loadPublishedPost(id: number, locale: string): Promise<StorefrontPostPayload | null> {
    const tenantId = currentTenantId();
    const lang = localeOf(locale);
    const value = await cache.getOrSet({
        key: CacheKeys.storefront.post(tenantId, id, lang),
        ttl: TTL,
        grace: GRACE,
        tags: [
            CacheTags.storefrontPost(tenantId, id),
            CacheTags.storefrontPostRefs(tenantId),
            CacheTags.storefrontPosts(tenantId),
        ],
        factory: async (ctx) => (await postUncached(id, lang)) ?? ctx.skip(),
    });
    return value ?? null;
}

/**
 * The DRAFT of a post of this shop as shoppers would see it once published (the preview link,
 * blog spec §3.8): the draft body and titles, the author's current name, computed stats. Never
 * cached. `null` for a post in the trash or not of this shop.
 */
export async function loadPostPreview(id: number, locale: string): Promise<StorefrontPostPayload | null> {
    const post = await ShopPost.query()
        .where("id", id)
        .where("tenant_id", tenant())
        .whereNull("deleted_at")
        .preload("translations")
        .first();
    if (!post) return null;
    const document = post.draft;
    const words = postWordCount(document);
    const titleFa = translationOf(post, "fa")?.title ?? "";
    const titleEn = text(translationOf(post, "en")?.title);
    const authorId = post.authorUserId === null ? null : Number(post.authorUserId);
    const authorName = authorId === null ? null : ((await publicAuthorNames([authorId])).get(authorId) ?? null);
    return buildPostPayload(
        post,
        document,
        {
            titleFa,
            titleEn,
            hasEn: titleEn !== null,
            authorName,
            readingMinutes: postReadingMinutes(words, "fa"),
            wordCount: words,
            excerptAutoFa: text(postExcerpt(document)),
            excerptAutoEn: null,
        },
        localeOf(locale),
    );
}

/** A node of the public category tree (categories without live posts are left out). */
export interface StorefrontPostCategoryNode {
    id: number;
    slug: string;
    name: string;
    description: string | null;
    post_count: number;
    children: StorefrontPostCategoryNode[];
}

/** One category's archive header. */
export interface StorefrontPostCategory {
    id: number;
    slug: string;
    name: string;
    description: string | null;
    has_en: boolean;
    seo: { title: string | null; description: string | null };
    noindex: boolean;
    cover: StorefrontPostImage | null;
    /** Its ancestors, the root first (breadcrumbs). */
    parents: StorefrontPostTermRef[];
    post_count: number;
    pages: number;
}

/** One tag's archive header. */
export interface StorefrontPostTag {
    id: number;
    slug: string;
    name: string;
    has_en: boolean;
    post_count: number;
    pages: number;
}

function plainCategories(rows: ShopPostCategory[]) {
    return rows.map((row) => ({ id: Number(row.id), parentId: row.parentId === null ? null : Number(row.parentId) }));
}

function descriptionIn(category: ShopPostCategory, locale: Locale): string | null {
    const en = locale === "en" && text(categoryTranslation(category, "en")?.name) !== null;
    return text(categoryTranslation(category, en ? "en" : "fa")?.description);
}

async function taxonomyUncached(locale: Locale): Promise<StorefrontPostCategoryNode[]> {
    const { rows } = await categoryMap();
    const { categoryLinks } = await liveLinks();
    const sets = categoryPostSets(plainCategories(rows), categoryLinks);
    const children = new Map<number | null, ShopPostCategory[]>();
    for (const row of rows) {
        const parent = row.parentId === null ? null : Number(row.parentId);
        children.set(parent, [...(children.get(parent) ?? []), row]);
    }
    const build = (parent: number | null, depth: number): StorefrontPostCategoryNode[] =>
        depth > 8
            ? []
            : (children.get(parent) ?? [])
                  .filter((row) => (sets.get(Number(row.id))?.size ?? 0) > 0)
                  .map((row) => ({
                      id: Number(row.id),
                      slug: row.slug,
                      name: categoryName(row, locale),
                      description: descriptionIn(row, locale),
                      post_count: sets.get(Number(row.id))?.size ?? 0,
                      children: build(Number(row.id), depth + 1),
                  }));
    return build(null, 1);
}

/** The category tree with live post counts in `locale` (cached). */
export async function loadPostTaxonomy(locale: string): Promise<StorefrontPostCategoryNode[]> {
    const tenantId = currentTenantId();
    const lang = localeOf(locale);
    return cache.getOrSet({
        key: CacheKeys.storefront.postTaxonomy(tenantId, lang),
        ttl: TTL,
        grace: GRACE,
        tags: [CacheTags.storefrontPostTaxonomy(tenantId), CacheTags.storefrontPosts(tenantId)],
        factory: () => taxonomyUncached(lang),
    });
}

async function categoryUncached(id: number, locale: Locale): Promise<StorefrontPostCategory | null> {
    const { rows, byId } = await categoryMap();
    const category = byId.get(id);
    if (!category) return null;
    const { categoryLinks } = await liveLinks();
    const count = categoryPostSets(plainCategories(rows), categoryLinks).get(id)?.size ?? 0;
    const parents: StorefrontPostTermRef[] = [];
    const seen = new Set<number>([id]);
    for (let parent = category.parentId === null ? null : Number(category.parentId); parent !== null;) {
        const row = byId.get(parent);
        if (!row || seen.has(parent)) break;
        seen.add(parent);
        parents.unshift(categoryRef(row, locale));
        parent = row.parentId === null ? null : Number(row.parentId);
    }
    const hasEn = text(categoryTranslation(category, "en")?.name) !== null;
    const target: Locale = locale === "en" && hasEn ? "en" : "fa";
    const translation = categoryTranslation(category, target);
    const { media } = await resolveRefs(
        { media: category.coverMediaId === null ? [] : [Number(category.coverMediaId)], collections: [], categories: [] },
        locale,
    );
    return {
        id,
        slug: category.slug,
        name: categoryName(category, locale),
        description: text(translation?.description),
        has_en: hasEn,
        seo: { title: text(translation?.seoTitle), description: text(translation?.seoDescription) },
        noindex: category.noindex,
        cover: imageOf(category.coverMediaId, null, media),
        parents,
        post_count: count,
        pages: pagesFor(count),
    };
}

/** One category's archive header in `locale`, or `null` (never cached). */
export async function loadPostCategory(id: number, locale: string): Promise<StorefrontPostCategory | null> {
    const tenantId = currentTenantId();
    const lang = localeOf(locale);
    const value = await cache.getOrSet({
        key: CacheKeys.storefront.postCategory(tenantId, id, lang),
        ttl: TTL,
        grace: GRACE,
        tags: [
            CacheTags.storefrontPostTaxonomy(tenantId),
            CacheTags.storefrontPosts(tenantId),
            CacheTags.storefrontPostRefs(tenantId),
        ],
        factory: async (ctx) => (await categoryUncached(id, lang)) ?? ctx.skip(),
    });
    return value ?? null;
}

async function tagUncached(id: number, locale: Locale): Promise<StorefrontPostTag | null> {
    const tag = await ShopPostTag.query().where("tenant_id", tenant()).where("id", id).preload("translations").first();
    if (!tag) return null;
    const { tagLinks } = await liveLinks();
    const count = new Set(tagLinks.filter((link) => link.tagId === id).map((link) => link.postId)).size;
    if (count === 0) return null;
    return {
        id,
        slug: tag.slug,
        name: tagName(tag, locale),
        has_en: text(tagTranslation(tag, "en")?.name) !== null,
        post_count: count,
        pages: pagesFor(count),
    };
}

/** One tag's archive header in `locale`, or `null` when it has no live post (never cached). */
export async function loadPostTag(id: number, locale: string): Promise<StorefrontPostTag | null> {
    const tenantId = currentTenantId();
    const lang = localeOf(locale);
    const value = await cache.getOrSet({
        key: CacheKeys.storefront.postTag(tenantId, id, lang),
        ttl: TTL,
        grace: GRACE,
        tags: [CacheTags.storefrontPostTaxonomy(tenantId), CacheTags.storefrontPosts(tenantId)],
        factory: async (ctx) => (await tagUncached(id, lang)) ?? ctx.skip(),
    });
    return value ?? null;
}

/** A sitemap entry: the blog index (`slug: ""`), a post, a category or a tag archive. */
export interface StorefrontPostSitemapEntry {
    kind: "index" | "post" | "category" | "tag";
    slug: string;
    has_en: boolean;
    lastmod: string;
}

export interface StorefrontPostSitemap {
    base_url: string;
    entries: StorefrontPostSitemapEntry[];
}

async function sitemapUncached(): Promise<StorefrontPostSitemap> {
    const tenantId = currentTenantId();
    const posts = await liveQuery()
        .where("shop_posts.noindex", false)
        .preload("publishedVersion", (version) => version.select("id", "post_id", "has_en", "title_en"))
        .orderBy("shop_posts.published_at", "desc")
        .orderBy("shop_posts.id", "desc");
    const base = await storefrontUrlFor(await shopIdentity(tenantId));
    const lastmodOf = new Map<number, string>();
    const entries: StorefrontPostSitemapEntry[] = [];
    for (const post of posts) {
        const version = post.publishedVersion as ShopPostVersion | null | undefined;
        const lastmod = iso(post.contentUpdatedAt ?? post.publishedAt ?? post.updatedAt)!;
        lastmodOf.set(Number(post.id), lastmod);
        entries.push({
            kind: "post",
            slug: post.slug,
            has_en: Boolean(version?.hasEn && version.titleEn?.trim()),
            lastmod,
        });
    }
    if (entries.length === 0) return { base_url: base, entries: [] };
    const latest = (ids: Iterable<number>): string | null => {
        let out: string | null = null;
        for (const id of ids) {
            const value = lastmodOf.get(id);
            if (value !== undefined && (out === null || value > out)) out = value;
        }
        return out;
    };
    const index: StorefrontPostSitemapEntry = {
        kind: "index",
        slug: "",
        has_en: entries.some((entry) => entry.has_en),
        lastmod: entries.map((entry) => entry.lastmod).reduce((a, b) => (b > a ? b : a)),
    };
    const { rows } = await categoryMap();
    const { categoryLinks, tagLinks } = await liveLinks();
    const sets = categoryPostSets(plainCategories(rows), categoryLinks);
    const taxonomy: StorefrontPostSitemapEntry[] = [];
    for (const row of rows) {
        if (row.noindex) continue;
        const lastmod = latest(sets.get(Number(row.id)) ?? []);
        if (lastmod === null) continue;
        taxonomy.push({
            kind: "category",
            slug: row.slug,
            has_en: text(categoryTranslation(row, "en")?.name) !== null,
            lastmod,
        });
    }
    const tagPosts = new Map<number, Set<number>>();
    for (const link of tagLinks) {
        if (!lastmodOf.has(link.postId)) continue;
        tagPosts.set(link.tagId, (tagPosts.get(link.tagId) ?? new Set()).add(link.postId));
    }
    const listed = [...tagPosts].filter(([, ids]) => ids.size >= SITEMAP_TAG_MIN_POSTS).map(([id]) => id);
    if (listed.length > 0) {
        const tags = await ShopPostTag.query()
            .where("tenant_id", tenant())
            .whereIn("id", listed)
            .preload("translations")
            .orderBy("id", "asc");
        for (const tag of tags) {
            taxonomy.push({
                kind: "tag",
                slug: tag.slug,
                has_en: text(tagTranslation(tag, "en")?.name) !== null,
                lastmod: latest(tagPosts.get(Number(tag.id)) ?? [])!,
            });
        }
    }
    return { base_url: base, entries: [index, ...entries, ...taxonomy] };
}

/** The blog's sitemap entries (cached; locale-free): live, indexable posts and archives. */
export async function loadPostSitemap(): Promise<StorefrontPostSitemap> {
    const tenantId = currentTenantId();
    return cache.getOrSet({
        key: CacheKeys.storefront.postSitemap(tenantId),
        ttl: TTL,
        grace: GRACE,
        tags: [CacheTags.storefrontSitemap(tenantId)],
        factory: () => sitemapUncached(),
    });
}

export interface StorefrontPostFeedItem {
    id: number;
    slug: string;
    title: string;
    excerpt: string;
    cover_url: string | null;
    cover_mime: string | null;
    published_at: string;
    content_updated_at: string | null;
    author_name: string | null;
    categories: string[];
}

export interface StorefrontPostFeed {
    base_url: string;
    shop: { name: string; description: string | null; logo_url: string | null };
    items: StorefrontPostFeedItem[];
}

async function feedUncached(): Promise<StorefrontPostFeed> {
    const tenantId = currentTenantId();
    const identity = await shopIdentity(tenantId);
    const base = await storefrontUrlFor(identity);
    const branding = await loadTenantBranding(identity.name);
    const { byId } = await categoryMap();
    const cards = await liveCards(ordered(liveQuery(), false).limit(POSTS_FEED_SIZE), "fa", byId);
    const trx = currentTrx();
    const ids = cards.map((card) => card.id);
    const links = (
        ids.length > 0
            ? await trx
                  .from("shop_post_category_links")
                  .where("tenant_id", tenant())
                  .whereIn("post_id", ids)
                  .select("post_id", "category_id")
            : []
    ) as Array<{ post_id: number | string; category_id: number | string }>;
    const names = new Map<number, string[]>();
    for (const link of links) {
        const category = byId.get(Number(link.category_id));
        if (!category) continue;
        const id = Number(link.post_id);
        names.set(id, [...(names.get(id) ?? []), categoryName(category, "fa")]);
    }
    return {
        base_url: base,
        shop: { name: branding.name, description: text(branding.tagline), logo_url: branding.logoUrl },
        items: cards.map((card) => ({
            id: card.id,
            slug: card.slug,
            title: card.title,
            excerpt: card.excerpt,
            cover_url: card.cover?.url ?? null,
            cover_mime: card.cover?.mime ?? null,
            published_at: card.published_at,
            content_updated_at: card.content_updated_at,
            author_name: card.author_name,
            categories: [
                ...(card.primary_category ? [card.primary_category.name] : []),
                ...(names.get(card.id) ?? []).filter((name) => name !== card.primary_category?.name),
            ],
        })),
    };
}

/** The RSS feed data: the latest {@link POSTS_FEED_SIZE} live posts in Persian (cached). */
export async function loadPostFeed(): Promise<StorefrontPostFeed> {
    const tenantId = currentTenantId();
    return cache.getOrSet({
        key: CacheKeys.storefront.postFeed(tenantId),
        ttl: TTL,
        grace: GRACE,
        tags: [CacheTags.storefrontPosts(tenantId), CacheTags.storefrontPostRefs(tenantId), CacheTags.storefrontTenant(tenantId)],
        factory: () => feedUncached(),
    });
}
