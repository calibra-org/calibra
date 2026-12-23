import { isPublicAuthorName, MAX_PINNED_POSTS, type PostBlock, type PostDocument } from "@raayti/composer/post";
import type { LinkValue } from "@raayti/links";
import { DateTime } from "luxon";

import { MEMBER_ROLES } from "#authz/roles";
import ShopPost from "#models/shop_post";
import ShopPostCategory from "#models/shop_post_category";
import ShopPostTag from "#models/shop_post_tag";
import ShopPostTranslation from "#models/shop_post_translation";
import ShopPostVersion from "#models/shop_post_version";
import { CacheInvalidation } from "#services/cache_invalidation";
import { importEditorialImages } from "#services/dev_demo_shop/editorial_images";
import { DEMO_COLLECTION_SLUGS } from "#services/dev_demo_shop/merchandising";
import type { DemoPicture } from "#services/dev_demo_shop/posts_content/blocks";
import { SHOWCASE_BLOGS } from "#services/dev_demo_shop/posts_content/showcase";
import {
    DEMO_TOPICS,
    type DemoBlog,
    type DemoTagSpec,
    type DemoCover,
    type DemoPostKit,
    type DemoProduct,
    type DemoPostSpec,
    type DemoTopic,
} from "#services/dev_demo_shop/posts_content/types";
import {
    RETIRED_VOLTA_POST_SLUGS,
    VOLTA_EDITORIAL_IMAGES,
    VOLTA_POST_CATEGORIES,
    VOLTA_POST_TAGS,
    VOLTA_POSTS,
} from "#services/dev_demo_shop/posts_content/volta";
import { ActorDirectory } from "#services/members/actor_directory";
import {
    assertPostPublishable,
    publishPostDocument,
    validateSubmittedPost,
    writePostDraft,
} from "#services/posts/post_document_service";
import { createPost, loadPostDetail, pinnedPostCount, translationOf } from "#services/posts/post_service";
import { createCategory, createTag } from "#services/posts/post_taxonomy_service";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * **LOCAL DEVELOPMENT ONLY** (plus staging's Volta). Demo blog posts for a demo shop
 * (`dev:demo-posts`): the categories, tags and posts of `posts_content/volta.ts`, written through
 * the post services (validated bodies, real versions, the publish busts) inside a tenant context
 * (`forEachTenant`). Products, photos and links come from the shop's own catalog.
 *
 * Demo rows are known by their fixed slugs ({@link DEMO_POST_SLUGS}, {@link DEMO_POST_CATEGORY_SLUGS},
 * {@link DEMO_POST_TAG_SLUGS}), the `DEMO_COLLECTION_SLUGS` precedent: a run upserts by slug (a
 * second run changes nothing), and `replace` first deletes exactly those rows (posts, then tags,
 * then categories; versions, slugs and taxonomy links go with them by cascade).
 */

const VOLTA_BLOG: DemoBlog = {
    categories: VOLTA_POST_CATEGORIES,
    tags: VOLTA_POST_TAGS,
    posts: VOLTA_POSTS,
    editorial: VOLTA_EDITORIAL_IMAGES,
    retired: RETIRED_VOLTA_POST_SLUGS,
};

/** The blog a shop's demo is written from; Volta's stands on its own in any shop without one. */
function blogFor(slug: string | undefined): DemoBlog {
    return (slug === undefined ? undefined : SHOWCASE_BLOGS[slug]) ?? VOLTA_BLOG;
}

export const DEMO_POST_SLUGS: readonly string[] = VOLTA_POSTS.map((post) => post.slug);
export const DEMO_POST_CATEGORY_SLUGS: readonly string[] = VOLTA_POST_CATEGORIES.map((category) => category.slug);
export const DEMO_POST_TAG_SLUGS: readonly string[] = VOLTA_POST_TAGS.map((tag) => tag.slug);

/**
 * How each topic finds its products: `name` matches the product's Persian name, `category` (anchored,
 * so a «لوازم جانبی گوشی» category is not «گوشی») one of its categories' names, and `exclude` drops
 * names that only mention the topic (a phone case is not a phone, a Galaxy Tab is not a Galaxy
 * phone). POSIX regexes, case-insensitive. A topic the shop has
 * nothing for finds nothing, and the blocks built on it drop out: a buying guide never recommends a
 * backpack or a washing machine.
 */
const PHONE_NAME = "^(گوشی|موبایل)( هوشمند| موبایل)?[ ]|smartphone|iphone|آیفون";
const PHONE_CATEGORY = "^(گوشی|گوشی هوشمند|گوشی موبایل|موبایل|smartphones?)$";
const NOT_A_PHONE = "قاب|کاور|محافظ|گلس|تبلت|[^a-z]tab[^a-z]|شارژر|کابل|هولدر|پایه|کیف|case|cover";
const TOPICS: Record<DemoTopic, { name: string; category?: string; exclude?: string }> = {
    phone: { name: PHONE_NAME, category: PHONE_CATEGORY, exclude: NOT_A_PHONE },
    iphone: { name: "iphone|آیفون|^(گوشی|موبایل).*(apple|اپل)", exclude: NOT_A_PHONE },
    samsung: { name: "^(گوشی|موبایل).*(samsung|سامسونگ|galaxy|گلکسی)|galaxy s[0-9]", exclude: NOT_A_PHONE },
    charger: { name: "^(شارژر|کابل)|charger", category: "^(شارژر|شارژر و کابل|کابل)$", exclude: "پاوربانک|power ?bank" },
    powerbank: { name: "پاوربانک|power ?bank|شارژر همراه", category: "^پاوربانک$" },
    headphone: { name: "^(هدفون|هندزفری|ایرفون|ایرباد)|earbud|headphone|airpods", category: "^(هدفون|هندزفری|هدفون و هندزفری)$" },
    laptop: { name: "^(لپ[ ‌]?تاپ|نوت[ ‌]?بوک)|laptop|notebook", category: "^(لپ[ ‌]?تاپ|نوت[ ‌]?بوک)$" },
    gaming: { name: "گیمینگ|gaming|دسته بازی|کنسول|joystick|gamepad", category: "^(کنسول بازی|لوازم گیمینگ|گیمینگ)$" },
    watch: { name: "^(ساعت هوشمند|مچ[ ‌]?بند)|smart ?watch|smartwatch", category: "^(ساعت هوشمند|مچ‌بند هوشمند)$" },
};

/** The topics a picture falls back to when its own topic has nothing: electronics, never a fridge. */
const PICTURE_FALLBACK: readonly DemoTopic[] = ["phone", "headphone", "powerbank", "charger", "laptop"];

/** Products read per topic. */
const TOPIC_DEPTH = 12;

interface TopicProduct {
    id: number;
    name: string;
    mediaId: number | null;
}

export interface DemoPostsResult {
    /** Demo posts that exist after the run. */
    posts: number;
    /** Of those, created by this run. */
    created: number;
    categories: number;
    tags: number;
    /** Posts the replace step deleted first. */
    removed: number;
    /** The demo post ids (for the cache busts). */
    postIds: number[];
}

const tenant = () => String(currentTenantId());

/**
 * The demo posts by the demo slug they were seeded under. `shop_post_slugs` holds every slug a
 * post has had (the current one included), so a post a merchant renamed is still found.
 */
async function demoPostsBySlug(blog: DemoBlog): Promise<Map<string, number>> {
    const rows = (await currentTrx()
        .from("shop_post_slugs")
        .where("tenant_id", tenant())
        .whereIn("slug", [...blog.posts.map((post) => post.slug), ...blog.retired])
        .select("slug", "post_id")) as Array<{ slug: string; post_id: number | string }>;
    return new Map(rows.map((row) => [row.slug, Number(row.post_id)]));
}

/** Deletes the posts of retired demo slugs (content the demo no longer carries); returns how many. */
async function removeRetiredPosts(blog: DemoBlog): Promise<number> {
    const retired = new Set<string>(blog.retired);
    const entries = [...(await demoPostsBySlug(blog)).entries()];
    const live = new Set(entries.filter(([slug]) => !retired.has(slug)).map(([, id]) => id));
    const doomed = [...new Set(entries.filter(([slug]) => retired.has(slug)).map(([, id]) => id))].filter((id) => !live.has(id));
    if (doomed.length > 0) await ShopPost.query().whereIn("id", doomed).delete();
    return doomed.length;
}

/** Ids of the demo posts (each once). */
async function demoPostIds(blog: DemoBlog): Promise<number[]> {
    return [...new Set((await demoPostsBySlug(blog)).values())];
}

/**
 * The demo categories by the demo slug they were seeded under, through `shop_post_category_slugs`
 * (every slug a category has had, the current one included), so a renamed one is still found.
 */
async function demoCategoriesBySlug(blog: DemoBlog): Promise<Map<string, number>> {
    const rows = (await currentTrx()
        .from("shop_post_category_slugs")
        .where("tenant_id", tenant())
        .whereIn(
            "slug",
            blog.categories.map((category) => category.slug),
        )
        .select("slug", "category_id")) as Array<{ slug: string; category_id: number | string }>;
    return new Map(rows.map((row) => [row.slug, Number(row.category_id)]));
}

/**
 * Deletes the demo posts, tags and categories (only those slugs). A merchant's own category nested
 * under a demo category moves to the top level first, so nothing of theirs is deleted.
 */
export async function removeDemoPosts(slug?: string): Promise<{ posts: number; tags: number; categories: number }> {
    const blog = blogFor(slug);
    const postIds = await demoPostIds(blog);
    if (postIds.length > 0) await ShopPost.query().whereIn("id", postIds).delete();
    const tags = await ShopPostTag.query()
        .whereIn(
            "slug",
            blog.tags.map((tag) => tag.slug),
        )
        .delete();
    const ids = new Set((await demoCategoriesBySlug(blog)).values());
    const categories = ids.size === 0 ? [] : await ShopPostCategory.query().whereIn("id", [...ids]);
    if (ids.size > 0) {
        await ShopPostCategory.query()
            .whereIn("parent_id", [...ids])
            .whereNotIn("id", [...ids])
            .update({ parent_id: null });
    }
    let left = categories;
    while (left.length > 0) {
        const parents = new Set(left.map((row) => (row.parentId === null ? null : Number(row.parentId))));
        const leaves = left.filter((row) => !parents.has(Number(row.id)));
        await ShopPostCategory.query()
            .whereIn(
                "id",
                leaves.map((row) => Number(row.id)),
            )
            .delete();
        left = left.filter((row) => parents.has(Number(row.id)));
    }
    return { posts: postIds.length, tags: Array.isArray(tags) ? tags.length : Number(tags), categories: ids.size };
}

async function topicProducts(topic: DemoTopic): Promise<TopicProduct[]> {
    const { name, category, exclude } = TOPICS[topic];
    const bindings: Array<string | number> = [tenant()];
    let where = "";
    if (category === undefined) {
        where += " AND t.name ~* ?";
        bindings.push(name);
    } else {
        where += ` AND (t.name ~* ? OR EXISTS (
                  SELECT 1 FROM product_category_links l
                    JOIN product_category_translations ct ON ct.category_id = l.category_id AND ct.locale = 'fa'
                   WHERE l.product_id = p.id AND ct.name ~* ?))`;
        bindings.push(name, category);
    }
    if (exclude !== undefined) {
        where += " AND t.name !~* ?";
        bindings.push(exclude);
    }
    bindings.push(name, TOPIC_DEPTH);
    const rows = (await currentTrx().rawQuery(
        `SELECT p.id, t.name,
                (SELECT pi.media_id FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.position LIMIT 1) AS media_id,
                (SELECT COUNT(*) FROM product_reviews r WHERE r.product_id = p.id) AS reviews
           FROM products p
           JOIN product_translations t ON t.product_id = p.id AND t.locale = 'fa'
          WHERE p.tenant_id = ? AND p.status = 'publish' AND p.deleted_at IS NULL${where}
          ORDER BY (p.stock_status = 'instock') DESC, (t.name ~* ?) DESC, reviews DESC, p.id
          LIMIT ?`,
        bindings,
    )) as { rows: Array<{ id: string; name: string; media_id: string | null }> };
    return rows.rows.map((row) => ({
        id: Number(row.id),
        name: row.name,
        mediaId: row.media_id === null ? null : Number(row.media_id),
    }));
}

async function categoryIdFor(topic: DemoTopic): Promise<number | null> {
    const row = (await currentTrx()
        .from("product_categories as c")
        .join("product_category_translations as t", (join) => {
            join.on("t.category_id", "c.id").andOnVal("t.locale", "fa");
        })
        .where("c.tenant_id", tenant())
        .whereRaw("t.name ~* ?", [TOPICS[topic].category ?? TOPICS[topic].name])
        .orderBy("c.id")
        .select("c.id")
        .first()) as { id: number | string } | undefined;
    return row ? Number(row.id) : null;
}

async function demoCollectionId(): Promise<number | null> {
    const rows = (await currentTrx()
        .from("collections")
        .where("tenant_id", tenant())
        .where("is_public", true)
        .select("id", "slug")
        .orderBy("id")) as Array<{ id: number | string; slug: string }>;
    const preferred = DEMO_COLLECTION_SLUGS.map((slug) => rows.find((row) => row.slug === slug)).find(Boolean);
    const row = preferred ?? rows[0];
    return row ? Number(row.id) : null;
}

interface CatalogProduct extends DemoProduct {
    inStock: boolean;
    reviews: number;
    price: number;
}

/**
 * Every published product of the shop with all its photos (by position), for the content's exact
 * picks (`kit.find`). Two statements; a demo catalog is a few hundred products.
 */
async function catalogProducts(): Promise<CatalogProduct[]> {
    const products = (await currentTrx().rawQuery(
        `SELECT p.id, t.name, p.stock_status = 'instock' AS in_stock,
                COALESCE(p.sale_price, p.regular_price, 0) AS price,
                (SELECT COUNT(*) FROM product_reviews r WHERE r.product_id = p.id) AS reviews
           FROM products p
           JOIN product_translations t ON t.product_id = p.id AND t.locale = 'fa'
          WHERE p.tenant_id = ? AND p.status = 'publish' AND p.deleted_at IS NULL`,
        [tenant()],
    )) as { rows: Array<{ id: string; name: string; in_stock: boolean; price: string; reviews: string }> };
    const images = (await currentTrx().rawQuery(
        `SELECT pi.product_id, pi.media_id
           FROM product_images pi
           JOIN products p ON p.id = pi.product_id
          WHERE p.tenant_id = ? AND p.status = 'publish' AND p.deleted_at IS NULL
          ORDER BY pi.product_id, pi.position, pi.id`,
        [tenant()],
    )) as { rows: Array<{ product_id: string; media_id: string }> };
    const photos = new Map<number, number[]>();
    for (const row of images.rows) {
        const list = photos.get(Number(row.product_id)) ?? [];
        if (!list.includes(Number(row.media_id))) list.push(Number(row.media_id));
        photos.set(Number(row.product_id), list);
    }
    return products.rows.map((row) => {
        const name = row.name;
        return {
            id: Number(row.id),
            name,
            photos: (photos.get(Number(row.id)) ?? []).map((media_id) => ({ media_id, alt: name.slice(0, 200) })),
            inStock: row.in_stock,
            reviews: Number(row.reviews),
            price: Number(row.price),
        };
    });
}

/** In stock first, then the most reviewed, then the cheapest (the base storage of a model), then the oldest. */
function preferred(left: CatalogProduct, right: CatalogProduct): number {
    if (left.inStock !== right.inStock) return left.inStock ? -1 : 1;
    if (left.reviews !== right.reviews) return right.reviews - left.reviews;
    if (left.price !== right.price) return left.price - right.price;
    return left.id - right.id;
}

/** Reads the catalog once and answers the content's lookups from memory. */
async function loadKit(
    postIds: Map<string, number>,
    categoryIds: Map<string, number>,
    editorial: Map<string, DemoPicture>,
): Promise<DemoPostKit> {
    const catalog = (await catalogProducts()).sort(preferred);
    const found = new Map<string, DemoProduct | null>();
    const find = (pattern: string): DemoProduct | null => {
        if (!found.has(pattern)) {
            const matcher = new RegExp(pattern, "iu");
            const hit = catalog.find((row) => matcher.test(row.name));
            found.set(pattern, hit ? { id: hit.id, name: hit.name, photos: hit.photos } : null);
        }
        return found.get(pattern) ?? null;
    };
    const matching = (pattern: string, count: number): DemoProduct[] => {
        const matcher = new RegExp(pattern, "iu");
        return catalog
            .filter((row) => matcher.test(row.name))
            .slice(0, count)
            .map(({ id, name, photos }) => ({ id, name, photos }));
    };
    const topics = new Map<DemoTopic, TopicProduct[]>();
    for (const topic of DEMO_TOPICS) topics.set(topic, await topicProducts(topic));
    const categories = new Map<DemoTopic, number | null>([
        ["charger", await categoryIdFor("charger")],
        ["phone", await categoryIdFor("phone")],
    ]);
    const collectionId = await demoCollectionId();
    const pictureOf = (product: TopicProduct | undefined): DemoPicture | null =>
        product?.mediaId ? { media_id: product.mediaId, alt: product.name.slice(0, 200) } : null;
    /** A topic's photos, or (when it has none) the first electronics topic that has some. */
    const photos = (topic: DemoTopic): TopicProduct[] => {
        const own = (topics.get(topic) ?? []).filter((row) => row.mediaId !== null);
        if (own.length > 0) return own;
        for (const other of PICTURE_FALLBACK) {
            const found = (topics.get(other) ?? []).filter((row) => row.mediaId !== null);
            if (found.length > 0) return found;
        }
        return [];
    };
    return {
        find,
        matching,
        editorial: (image) => editorial.get(image.url) ?? null,
        products: (topic, count, skip = 0) => (topics.get(topic) ?? []).slice(skip, skip + count).map((row) => row.id),
        picture: (topic, index = 0) => pictureOf(photos(topic)[index]),
        pictures: (topic, count) =>
            photos(topic)
                .map(pictureOf)
                .filter((picture): picture is DemoPicture => picture !== null)
                .slice(0, count),
        categoryLink: (topic, fallbackQuery): LinkValue => {
            const id = categories.get(topic) ?? null;
            return id === null ? { v: 1, kind: "search", query: fallbackQuery } : { v: 1, kind: "category", id };
        },
        product: (id) => (id === undefined ? null : { v: 1, kind: "product", id }),
        post: (slug) => {
            const id = postIds.get(slug);
            return id === undefined ? null : { v: 1, kind: "post", id };
        },
        postCategory: (slug) => {
            const id = categoryIds.get(slug);
            return id === undefined ? null : { v: 1, kind: "post_category", id };
        },
        collectionId,
    };
}

/** Finds or creates each demo category (parents first); a merchant's later edits to one are kept. */
async function upsertCategories(blog: DemoBlog): Promise<Map<string, number>> {
    const ids = new Map<string, number>();
    const seeded = await demoCategoriesBySlug(blog);
    for (const spec of blog.categories) {
        const existing = seeded.get(spec.slug);
        if (existing !== undefined) {
            ids.set(spec.slug, existing);
            continue;
        }
        const parentId = spec.parent ? (ids.get(spec.parent) ?? null) : null;
        const category = await createCategory(null, {
            name: { fa: spec.name },
            slug: spec.slug,
            parent_id: parentId,
            description: { fa: spec.description },
        });
        ids.set(spec.slug, Number(category.id));
    }
    return ids;
}

/** Finds or creates each demo tag; a merchant tag with the same folded name is reused (and never deleted by `replace`). */
async function upsertTags(specs: DemoTagSpec[]): Promise<Map<string, number>> {
    const ids = new Map<string, number>();
    for (const spec of specs) {
        const existing = await ShopPostTag.query().where("tenant_id", tenant()).where("slug", spec.slug).first();
        if (existing) {
            ids.set(spec.slug, Number(existing.id));
            continue;
        }
        const { tag } = await createTag(null, { name: { fa: spec.name }, slug: spec.slug });
        ids.set(spec.slug, Number(tag.id));
    }
    return ids;
}

/** The shop owner (lowest id) and, when there is one, a staff or admin member: the posts' authors. */
async function demoAuthors(): Promise<{ owner: number | null; staff: number | null }> {
    const rows = (await currentTrx()
        .from("users")
        .where("tenant_id", tenant())
        .whereIn("role", [...MEMBER_ROLES])
        .whereNull("deleted_at")
        .orderBy("id")
        .select("id", "role")) as Array<{ id: number | string; role: string }>;
    const owner = rows.find((row) => row.role === "owner");
    const staff = rows.find((row) => row.role === "staff") ?? rows.find((row) => row.role === "admin");
    return { owner: owner ? Number(owner.id) : null, staff: staff ? Number(staff.id) : null };
}

/** The byline a demo post prints when its author's name would not (a handle, a role word or none). */
export const DEMO_AUTHOR_NAME = "سارا احمدی";

/** The handle a `byline: "shop"` post keeps as its author name. */
const DEMO_HANDLE_AUTHOR = "admin";

/**
 * Whether a demo author's name would not print as a byline (a handle, a role word or none). The
 * member's account is never renamed (on staging that is a real operator): their demo posts' published
 * versions carry {@link DEMO_AUTHOR_NAME} as the public byline instead.
 */
async function needsDemoByline(userId: number | null): Promise<boolean> {
    if (userId === null) return false;
    const label = (await ActorDirectory.labels(currentTenantId(), [userId], currentTrx())).get(userId);
    return !isPublicAuthorName(label?.name);
}

/**
 * Writes a post's meta as the spec says: excerpt, SEO, cover, author, taxonomy, pin. A shop that
 * already has {@link MAX_PINNED_POSTS} pinned posts keeps them, and the demo post stays unpinned.
 */
async function applyMeta(
    post: ShopPost,
    spec: DemoPostSpec,
    kit: DemoPostKit,
    taxonomy: { categoryIds: number[]; tagIds: number[] },
    authorId: number | null,
    usedCovers: Set<number>,
): Promise<void> {
    const cover = spec.cover === null ? null : coverFor(kit, spec.cover, usedCovers);
    if (cover) usedCovers.add(cover.media_id);
    const fa =
        translationOf(post, "fa") ?? (await ShopPostTranslation.create({ postId: post.id, locale: "fa", title: spec.title }));
    fa.merge({
        excerpt: spec.excerpt,
        seoTitle: spec.seoTitle ?? null,
        seoDescription: spec.seoDescription,
        focusKeyword: spec.focusKeyword ?? null,
        coverAlt: cover?.alt ?? null,
    });
    if (fa.$isDirty) await fa.save();

    const trx = currentTrx();
    const postId = Number(post.id);
    await trx.from("shop_post_category_links").where("tenant_id", tenant()).where("post_id", postId).delete();
    await trx.from("shop_post_tag_links").where("tenant_id", tenant()).where("post_id", postId).delete();
    if (taxonomy.categoryIds.length > 0) {
        await trx
            .table("shop_post_category_links")
            .insert(
                taxonomy.categoryIds.map((categoryId) => ({ tenant_id: tenant(), post_id: postId, category_id: categoryId })),
            );
    }
    if (taxonomy.tagIds.length > 0) {
        await trx
            .table("shop_post_tag_links")
            .insert(taxonomy.tagIds.map((tagId) => ({ tenant_id: tenant(), post_id: postId, tag_id: tagId })));
    }

    post.coverMediaId = cover ? cover.media_id : null;
    post.authorUserId = authorId === null ? null : authorId;
    post.primaryCategoryId = taxonomy.categoryIds[0] === undefined ? null : taxonomy.categoryIds[0];
    post.deletedAt = null;
    if (spec.pinned && !post.pinned && (await pinnedPostCount()) < MAX_PINNED_POSTS) {
        const row = (await trx
            .from("shop_posts")
            .where("tenant_id", tenant())
            .where("pinned", true)
            .max("pin_position as top")
            .first()) as { top: number | string | null } | undefined;
        post.pinned = true;
        post.pinPosition = row?.top === null || row?.top === undefined ? 0 : Number(row.top) + 1;
    } else if (!spec.pinned && post.pinned) {
        post.pinned = false;
        post.pinPosition = null;
    }
    if (post.$isDirty) await post.save();
}

/**
 * The cover a spec asks for: its editorial photo when imported, else its product's `photo`-th
 * picture, else that product's next ones, else the topic's photos, skipping any another post
 * already took (no two posts share a cover).
 */
function coverFor(kit: DemoPostKit, spec: DemoCover, used: Set<number>): DemoPicture | null {
    const own = kit.find(spec.find)?.photos ?? [];
    const start = spec.photo ?? 0;
    const editorial = spec.editorial ? kit.editorial(spec.editorial) : null;
    const candidates = [
        ...(editorial ? [editorial] : []),
        ...own.slice(start),
        ...own.slice(0, start),
        ...(spec.topic ? kit.pictures(spec.topic, 12) : []),
    ];
    return candidates.find((picture) => !used.has(picture.media_id)) ?? null;
}

/**
 * Drops the pictures a post would show twice: an image or gallery tile that repeats the cover or a
 * photo shown earlier in the body. A gallery left with fewer than two tiles goes.
 */
function withoutRepeatedPhotos(blocks: PostBlock[], coverMediaId: number | null): PostBlock[] {
    const seen = new Set<number>(coverMediaId === null ? [] : [coverMediaId]);
    const out: PostBlock[] = [];
    for (const block of blocks) {
        if (block.type === "image") {
            if (seen.has(block.attrs.media_id)) continue;
            seen.add(block.attrs.media_id);
        } else if (block.type === "gallery") {
            const items = block.attrs.items.filter((item) => !seen.has(item.media_id));
            if (items.length < 2) continue;
            for (const item of items) seen.add(item.media_id);
            if (items.length !== block.attrs.items.length) {
                const columns = block.attrs.layout === "grid" ? { columns: items.length % 3 === 0 ? 3 : 2 } : {};
                out.push({ ...block, attrs: { ...block.attrs, items, ...columns } } as PostBlock);
                continue;
            }
        }
        out.push(block);
    }
    return out;
}

/** Moves a just-published post's dates `days` back, so the blog reads like it was written over weeks. */
async function backdate(post: ShopPost, version: ShopPostVersion | null, days: number, now: DateTime): Promise<void> {
    const when = now.minus({ days });
    if (version) {
        version.createdAt = when;
        await version.save();
    }
    post.publishedAt = when;
    post.createdAt = when.minus({ hours: 20 });
    await post.save();
}

/**
 * Writes the body and puts the post in its state. A post that exists already is only re-published
 * when its body or title changed (an identical publish writes no version), so a re-run is a no-op.
 */
async function writeBody(
    post: ShopPost,
    spec: DemoPostSpec,
    kit: DemoPostKit,
    actorId: number | null,
    created: boolean,
    now: DateTime,
): Promise<void> {
    const titles = { fa: spec.title, en: null };
    const cover = post.coverMediaId === null ? null : Number(post.coverMediaId);
    const build = async (blocks: ReturnType<DemoPostSpec["body"]>): Promise<PostDocument> =>
        (await validateSubmittedPost(null, { type: "doc", content: withoutRepeatedPhotos(blocks, cover) }, post.draft)).document;
    const document = await build(spec.body(kit));

    if (spec.state === "draft") {
        await writePostDraft(post, document, titles, actorId);
        return;
    }

    if (spec.state === "scheduled") {
        await writePostDraft(post, document, titles, actorId);
        if (post.publishedVersionId !== null) return;
        assertPostPublishable(null, post, document);
        const pending = post.scheduledPublishAt !== null && post.scheduledPublishAt > now;
        post.scheduledPublishAt = pending ? post.scheduledPublishAt : now.plus({ days: spec.days }).startOf("hour");
        post.scheduledDocument = document;
        post.scheduledTitles = titles;
        post.scheduledBy = actorId;
        if (post.$isDirty) await post.save();
        return;
    }

    if (created && spec.earlier) {
        const first = await build(spec.earlier(kit));
        await writePostDraft(post, first, titles, actorId);
        assertPostPublishable(null, post, first);
        const { version } = await publishPostDocument(post, first, actorId, { source: "publish" });
        await backdate(post, version, spec.days, now);
        await writePostDraft(post, document, titles, actorId);
        const { version: update } = await publishPostDocument(post, document, actorId, {
            source: "publish",
            note: "به‌روزرسانی",
        });
        if (update) {
            update.createdAt = now.minus({ days: 2 });
            await update.save();
            post.contentUpdatedAt = update.createdAt;
            await post.save();
        }
        return;
    }

    await writePostDraft(post, document, titles, actorId);
    assertPostPublishable(null, post, document);
    const { version } = await publishPostDocument(post, document, actorId, { source: "publish" });
    if (created) await backdate(post, version, spec.days, now);
}

/**
 * Seeds the demo blog in the current tenant: categories, tags, then the posts (rows and meta first,
 * so bodies can link to each other, then the bodies, publishes and schedule). Busts the blog's
 * public reads at the end.
 */
export async function seedDemoPosts(
    options: { slug?: string; replace?: boolean; now?: DateTime; log?: (message: string) => void } = {},
): Promise<DemoPostsResult> {
    const now = options.now ?? DateTime.utc();
    const blog = blogFor(options.slug);
    const retired = await removeRetiredPosts(blog);
    if (retired > 0) options.log?.(`removed ${retired} retired demo posts`);
    const removed = options.replace ? (await removeDemoPosts(options.slug)).posts : 0;
    if (removed > 0) options.log?.(`removed ${removed} demo posts`);

    const categoryIds = await upsertCategories(blog);
    const tagIds = await upsertTags(blog.tags);
    const authors = await demoAuthors();
    const demoByline = new Map<number | null, boolean>();
    for (const id of [authors.owner, authors.staff]) demoByline.set(id, await needsDemoByline(id));

    const existing = new Map<string, ShopPost>();
    for (const [slug, id] of await demoPostsBySlug(blog)) {
        existing.set(slug, await ShopPost.query().where("id", id).firstOrFail());
    }

    const postIds = new Map<string, number>();
    const rows: Array<{
        spec: DemoPostSpec;
        post: ShopPost;
        created: boolean;
        authorId: number | null;
        taxonomy: { categoryIds: number[]; tagIds: number[] };
    }> = [];
    for (const spec of blog.posts) {
        const authorId = spec.author === "staff" ? (authors.staff ?? authors.owner) : authors.owner;
        const taxonomy = {
            categoryIds: spec.categories.map((slug) => categoryIds.get(slug)).filter((id): id is number => id !== undefined),
            tagIds: [...new Set(spec.tags.map((slug) => tagIds.get(slug)).filter((id): id is number => id !== undefined))],
        };
        let post = existing.get(spec.slug) ?? null;
        const created = post === null;
        if (post === null) {
            post = await createPost(null, { title: { fa: spec.title }, slug: spec.slug }, authorId);
        } else {
            await loadPostDetail(post);
        }
        rows.push({ spec, post, created, authorId, taxonomy });
        postIds.set(spec.slug, Number(post.id));
    }

    const editorial = await importEditorialImages(blog.editorial, options.log);
    options.log?.(
        `editorial photos: ${editorial.size} of ${new Set(blog.editorial.map((image) => image.url)).size} in the media library`,
    );
    const kit = await loadKit(postIds, categoryIds, editorial);
    const usedCovers = new Set<number>();
    for (const { spec, post, authorId, taxonomy } of rows) {
        await applyMeta(post, spec, kit, taxonomy, authorId, usedCovers);
    }
    for (const { spec, post, created, authorId } of rows) {
        await writeBody(post, spec, kit, authorId, created, now);
        const byline = spec.byline === "shop" ? DEMO_HANDLE_AUTHOR : demoByline.get(authorId) ? DEMO_AUTHOR_NAME : null;
        if (byline !== null) {
            await currentTrx()
                .from("shop_post_versions")
                .where("tenant_id", tenant())
                .where("post_id", Number(post.id))
                .update({ author_name: byline });
        }
        options.log?.(`${created ? "created" : "kept"} ${spec.slug} (${spec.state})`);
    }

    const ids = [...postIds.values()];
    await CacheInvalidation.postsChanged(currentTenantId(), ids, { linkAffecting: true, taxonomyAffecting: true });
    await CacheInvalidation.postTaxonomyChanged(currentTenantId());
    return {
        posts: ids.length,
        created: rows.filter((row) => row.created).length,
        categories: categoryIds.size,
        tags: tagIds.size,
        removed,
        postIds: ids,
    };
}
