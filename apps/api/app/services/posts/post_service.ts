import type { HttpContext } from "@adonisjs/core/http";
import i18nManager from "@adonisjs/i18n/services/main";
import { canonicalJson, checkPlainText, SITE_SCOPE } from "@raayti/composer";
import {
    emptyPostDocument,
    isValidPostSlug,
    MAX_CATEGORIES_PER_POST,
    MAX_PINNED_POSTS,
    MAX_TAGS_PER_POST,
    nextFreePostSlug,
    normalizePostSlug,
    type PostDocument,
    postSlugProblem,
    POST_FIELD_MAX,
} from "@raayti/composer/post";
import { escapeLike } from "@raayti/links";
import { DateTime } from "luxon";

import { MEMBER_ROLES } from "#authz/roles";
import Media from "#models/media";
import ShopPost from "#models/shop_post";
import ShopPostSlug from "#models/shop_post_slug";
import ShopPostTranslation from "#models/shop_post_translation";
import type ShopPostVersion from "#models/shop_post_version";
import { recordAudit } from "#services/admin_audit_log_service";
import { sha256 } from "#services/composer/tokens";
import { ActorDirectory } from "#services/members/actor_directory";
import { isUniqueViolation } from "#services/pages/page_rules";
import {
    assertCanAffectLive,
    authorNotMember,
    categoryNotFound,
    MAX_SHOP_POSTS,
    pinLimit,
    POST_SLUG_HISTORY_MAX,
    postMediaNotFound,
    type PostMetaField,
    postNeverPublished,
    postNotFound,
    postNotTrashed,
    postReferenced,
    postsLimit,
    postSlugInvalid,
    postSlugReserved,
    postSlugTaken,
    postTextInvalid,
    postTitleRequired,
    postTrashed,
    publishedAtInvalid,
    relatedPostInvalid,
    tagNotFound,
    tooManyCategories,
    tooManyTags,
} from "#services/posts/post_rules";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Blog posts: the entity side (blog spec §3.2, §3.4). Create, meta edits with the §3.2.1
 * live-affecting gate, slug rules and history, trash / restore / delete permanently, duplicate and
 * the references that guard a permanent delete. The body and its title (draft content, D6) are
 * written by the draft pipeline, never here. Every query rides the request transaction (RLS) and
 * filters on the tenant explicitly on top.
 */

const tenant = () => String(currentTenantId());

type Locale = "fa" | "en";

/** The id columns of `shop_post_versions` every admin read needs (the document stays unread). */
export const LIVE_VERSION_COLUMNS = [
    "id",
    "post_id",
    "number",
    "document_hash",
    "title_fa",
    "title_en",
    "reading_minutes",
    "word_count",
    "created_at",
] as const;

/** `sha256(canonicalJson(document))`: the draft / version hash. */
export function postDocumentHash(document: PostDocument): string {
    return sha256(canonicalJson(document));
}

/** Loads what the admin shows of a post: translations and the live version's summary columns. */
export async function loadPostDetail(post: ShopPost): Promise<void> {
    await post.load((loader) => {
        loader.load("translations").load("publishedVersion", (query) => query.select(...LIVE_VERSION_COLUMNS));
    });
}

/** Loads a post of this shop (any state) with its translations and live summary; 404 `E_POST_NOT_FOUND`. */
export async function findPost(ctx: HttpContext | null, id: unknown, options: { lock?: boolean } = {}): Promise<ShopPost> {
    const numeric = Number(id);
    if (!Number.isSafeInteger(numeric) || numeric <= 0) throw postNotFound(ctx);
    const query = ShopPost.query().where("id", numeric).where("tenant_id", tenant());
    if (options.lock) query.forUpdate();
    const post = await query.first();
    if (!post) throw postNotFound(ctx);
    await loadPostDetail(post);
    return post;
}

/** A post that may still be edited: not trashed (409 `E_POST_TRASHED`). */
export async function findEditablePost(
    ctx: HttpContext | null,
    id: unknown,
    options: { lock?: boolean } = {},
): Promise<ShopPost> {
    const post = await findPost(ctx, id, options);
    if (post.deletedAt !== null) throw postTrashed(ctx);
    return post;
}

/** The post's translation in `locale`, if any. */
export function translationOf(post: ShopPost, locale: Locale): ShopPostTranslation | undefined {
    return (post.translations as ShopPostTranslation[] | undefined)?.find((row) => row.locale === locale);
}

/** The draft `{ fa, en? }` titles (en only when it has text). */
export function titleOf(post: ShopPost): { fa: string; en?: string } {
    const fa = translationOf(post, "fa")?.title ?? "";
    const en = translationOf(post, "en")?.title?.trim();
    return en ? { fa, en } : { fa };
}

/** Old slugs of a post, newest first (the current slug excluded). */
export async function oldSlugsOf(post: ShopPost): Promise<string[]> {
    const rows = await ShopPostSlug.query()
        .where("post_id", String(post.id))
        .where("tenant_id", tenant())
        .whereNot("slug", post.slug)
        .orderBy("created_at", "desc")
        .orderBy("id", "desc");
    return rows.map((row) => row.slug);
}

/**
 * Serializes post creation per shop for the rest of the request transaction, so two concurrent
 * creates cannot both pass the {@link MAX_SHOP_POSTS} check.
 */
async function lockPostCreation(): Promise<void> {
    await currentTrx().rawQuery("select pg_advisory_xact_lock(hashtextextended('raayti.shop_posts.create:' || ?::text, 0))", [
        tenant(),
    ]);
}

/**
 * Serializes pinning per shop for the rest of the request transaction, so two concurrent pins can't
 * both pass the {@link MAX_PINNED_POSTS} count and leave more pinned posts than the storefront and
 * the pin reorder accept.
 */
async function lockPostPinning(): Promise<void> {
    await currentTrx().rawQuery("select pg_advisory_xact_lock(hashtextextended('raayti.shop_posts.pin:' || ?::text, 0))", [
        tenant(),
    ]);
}

/** How many posts the shop has, trashed ones included. */
export async function postCount(): Promise<number> {
    const row = await ShopPost.query().where("tenant_id", tenant()).count("* as total").first();
    return Number(row?.$extras.total ?? 0);
}

export type PostSlugReason = null | "invalid" | "reserved" | "taken" | "history";

/**
 * Whether `raw` can be `postId`'s slug (or a new post's, without `postId`): normalized, then the
 * shape and reserved-segment rules, then the shop's slug rows (a current slug of another post is
 * `taken`, an old one `history`; the post's own old slugs are free for it).
 */
export async function checkSlug(
    raw: string,
    postId: number | null,
): Promise<{ slug: string; available: boolean; reason: PostSlugReason }> {
    const slug = normalizePostSlug(raw);
    const problem = postSlugProblem(slug);
    if (problem) return { slug, available: false, reason: problem };
    const row = await ShopPostSlug.query().where("tenant_id", tenant()).where("slug", slug).first();
    if (!row || (postId !== null && Number(row.postId) === postId)) return { slug, available: true, reason: null };
    const owner = await ShopPost.query().where("id", String(row.postId)).where("tenant_id", tenant()).first();
    return { slug, available: false, reason: owner && owner.slug === slug ? "taken" : "history" };
}

/** The normalized slug, or the field error for a slug that cannot be used. */
async function assertSlugAvailable(ctx: HttpContext | null, raw: string, postId: number | null): Promise<string> {
    const check = await checkSlug(raw, postId);
    if (check.reason === "invalid") throw postSlugInvalid(ctx);
    if (check.reason === "reserved") throw postSlugReserved(ctx);
    if (!check.available) throw postSlugTaken(ctx);
    return check.slug;
}

/** A free slug from `base` (`base`, `base-2`, …; never a reserved blog segment). */
export async function freePostSlugFrom(base: string): Promise<string> {
    const root = normalizePostSlug(base);
    const valid = isValidPostSlug(root) || postSlugProblem(root) === "reserved" ? root : `post-${root}`.slice(0, 80);
    const start = valid.replace(/-+$/, "") || "post";
    const rows = await ShopPostSlug.query()
        .where("tenant_id", tenant())
        .whereRaw("slug like ? escape '\\'", [`${escapeLike(start)}%`])
        .select("slug");
    return nextFreePostSlug(start, new Set(rows.map((row) => row.slug)));
}

/**
 * Whether `slug` is still the one made from `title` (`root` or `root-N`, the shape
 * {@link freePostSlugFrom} gives): the slug was never chosen by hand, so it may follow the title.
 */
export function slugFollowsTitle(slug: string, title: string): boolean {
    const root = normalizePostSlug(title).replace(/-+$/, "");
    if (root === "") return false;
    const shapes = [root, `post-${root}`.slice(0, 80)];
    return shapes.some((base) => slug === base || (slug.startsWith(`${base}-`) && /^\d+$/.test(slug.slice(base.length + 1))));
}

/**
 * A never-published post's slug follows its Persian title while it is still the one made from the
 * previous title (a new post's «نوشتهٔ بی‌عنوان» slug becomes the real title's once it is typed). A
 * slug chosen by hand, a published or a scheduled post keeps its address. The old slug row is
 * dropped, not kept as a redirect: nothing ever linked to an unpublished address. The caller
 * row-locks the post. Returns whether the slug changed.
 */
export async function followTitleWithSlug(post: ShopPost, previousTitle: string, nextTitle: string): Promise<boolean> {
    if (post.publishedAt !== null || post.publishedVersionId !== null || post.scheduledPublishAt !== null) return false;
    const nextRoot = normalizePostSlug(nextTitle).replace(/-+$/, "");
    if (nextRoot === "" || nextRoot === normalizePostSlug(previousTitle).replace(/-+$/, "")) return false;
    if (!slugFollowsTitle(post.slug, previousTitle)) return false;
    const previous = post.slug;
    await ShopPostSlug.query().where("tenant_id", tenant()).where("post_id", String(post.id)).where("slug", previous).delete();
    const slug = await freePostSlugFrom(nextTitle);
    await insertSlug(null, Number(post.id), slug);
    post.slug = slug;
    return slug !== previous;
}

/** Text a title, excerpt or SEO field may hold (no markup, no bidi overrides, one line). */
function plain(ctx: HttpContext | null, raw: string, maxLength: number, field: string): string {
    const result = checkPlainText(raw, { maxLength });
    if (!result.ok) throw postTextInvalid(ctx, result.code, field);
    return result.value;
}

/** Writes a current slug row (a race on the unique index → `E_POST_SLUG_TAKEN`). */
async function insertSlug(ctx: HttpContext | null, postId: number, slug: string): Promise<void> {
    try {
        await ShopPostSlug.create({ postId, slug, createdAt: DateTime.utc() });
    } catch (error) {
        if (isUniqueViolation(error)) throw postSlugTaken(ctx);
        throw error;
    }
}

/** 422 unless `id` is an image in this shop's media library. */
export async function assertImage(ctx: HttpContext | null, id: number, field: string): Promise<void> {
    const media = await Media.query().where("id", id).where("tenant_id", tenant()).where("mime", "like", "image/%").first();
    if (!media) throw postMediaNotFound(ctx, field);
}

/** 422 unless `userId` is a live staff membership of this shop. */
async function assertAuthor(ctx: HttpContext | null, userId: number): Promise<void> {
    const row = await currentTrx()
        .from("users")
        .where("tenant_id", tenant())
        .where("id", userId)
        .whereIn("role", [...MEMBER_ROLES])
        .whereNull("deleted_at")
        .first();
    if (!row) throw authorNotMember(ctx);
}

/** 422 unless every id is a row of `table` in this shop. */
async function assertRows(table: string, ids: readonly number[], fail: () => Error): Promise<void> {
    if (ids.length === 0) return;
    const rows = (await currentTrx()
        .from(table)
        .where("tenant_id", tenant())
        .whereIn("id", [...ids])
        .select("id")) as Array<{
        id: number | string;
    }>;
    if (new Set(rows.map((row) => Number(row.id))).size !== new Set(ids).size) throw fail();
}

/** Pinned posts of the shop, the trash left out (the {@link MAX_PINNED_POSTS} cap counts these). */
export async function pinnedPostCount(): Promise<number> {
    const row = await ShopPost.query()
        .where("tenant_id", tenant())
        .where("pinned", true)
        .whereNull("deleted_at")
        .count("* as total")
        .first();
    return Number(row?.$extras.total ?? 0);
}

/** Category and tag ids per post (sorted). */
export async function taxonomyOf(postIds: readonly number[]): Promise<Map<number, { categoryIds: number[]; tagIds: number[] }>> {
    const out = new Map<number, { categoryIds: number[]; tagIds: number[] }>(
        postIds.map((id) => [id, { categoryIds: [], tagIds: [] }]),
    );
    if (postIds.length === 0) return out;
    const trx = currentTrx();
    const categories = (await trx
        .from("shop_post_category_links")
        .where("tenant_id", tenant())
        .whereIn("post_id", [...postIds])
        .select("post_id", "category_id")) as Array<{ post_id: number | string; category_id: number | string }>;
    const tags = (await trx
        .from("shop_post_tag_links")
        .where("tenant_id", tenant())
        .whereIn("post_id", [...postIds])
        .select("post_id", "tag_id")) as Array<{ post_id: number | string; tag_id: number | string }>;
    for (const row of categories) out.get(Number(row.post_id))?.categoryIds.push(Number(row.category_id));
    for (const row of tags) out.get(Number(row.post_id))?.tagIds.push(Number(row.tag_id));
    for (const entry of out.values()) {
        entry.categoryIds.sort((a, b) => a - b);
        entry.tagIds.sort((a, b) => a - b);
    }
    return out;
}

/** Each post's manual related posts, in display order (`position`). */
export async function relatedOf(postIds: readonly number[]): Promise<Map<number, number[]>> {
    const out = new Map<number, number[]>(postIds.map((id) => [id, []]));
    if (postIds.length === 0) return out;
    const rows = (await currentTrx()
        .from("shop_post_related")
        .where("tenant_id", tenant())
        .whereIn("post_id", [...postIds])
        .orderBy("position", "asc")
        .orderBy("related_post_id", "asc")
        .select("post_id", "related_post_id")) as Array<{ post_id: number | string; related_post_id: number | string }>;
    for (const row of rows) out.get(Number(row.post_id))?.push(Number(row.related_post_id));
    return out;
}

/** Replaces a post's manual related posts with `ids`, in that order. */
async function writeRelated(postId: number, ids: readonly number[]): Promise<void> {
    const trx = currentTrx();
    await trx.from("shop_post_related").where("tenant_id", tenant()).where("post_id", postId).delete();
    if (ids.length === 0) return;
    await trx
        .table("shop_post_related")
        .insert(
            ids.map((relatedId, position) => ({ tenant_id: tenant(), post_id: postId, related_post_id: relatedId, position })),
        );
}

/** URLs of media rows of this shop by id. */
export async function mediaUrls(ids: ReadonlyArray<number | null>): Promise<Map<number, string>> {
    const wanted = [...new Set(ids.filter((id): id is number => id !== null))];
    if (wanted.length === 0) return new Map();
    const rows = await Media.query().whereIn("id", wanted).where("tenant_id", tenant()).select("id", "url");
    return new Map(rows.map((row) => [Number(row.id), row.url]));
}

/**
 * What the dashboard calls each member: the display name, else the account email's local part.
 * Admin-only: anything shoppers or an AI connection read uses {@link publicAuthorNames}.
 */
export async function authorNames(ids: ReadonlyArray<number | null>): Promise<Map<number, string>> {
    const labels = await ActorDirectory.labels(currentTenantId(), [...ids], currentTrx());
    const out = new Map<number, string>();
    for (const [id, { label }] of labels) {
        const name = label ?? "";
        out.set(id, name.includes("@") ? (name.split("@")[0] ?? "") : name);
    }
    return out;
}

/**
 * The public name of each author (the version's `author_name`, the storefront byline, RSS and
 * JSON-LD): the member's or account's display name only. A member without one is absent, so the post
 * shows no author; no part of an email is ever published.
 */
export async function publicAuthorNames(ids: ReadonlyArray<number | null>): Promise<Map<number, string>> {
    const labels = await ActorDirectory.labels(currentTenantId(), [...ids], currentTrx());
    const out = new Map<number, string>();
    for (const [id, { name }] of labels) if (name) out.set(id, name);
    return out;
}

async function linkTaxonomy(postId: number, categoryIds: readonly number[], tagIds: readonly number[]): Promise<void> {
    const trx = currentTrx();
    if (categoryIds.length > 0) {
        await trx
            .table("shop_post_category_links")
            .insert(categoryIds.map((categoryId) => ({ tenant_id: tenant(), post_id: postId, category_id: categoryId })));
    }
    if (tagIds.length > 0) {
        await trx
            .table("shop_post_tag_links")
            .insert(tagIds.map((tagId) => ({ tenant_id: tenant(), post_id: postId, tag_id: tagId })));
    }
}

export interface CreatePostInput {
    title: { fa: string };
    slug?: string | null;
    category_ids?: number[];
    tag_ids?: number[];
}

/**
 * Creates a never-published, hidden post with an empty body: its Persian draft title, a slug (the
 * given one, validated; else one from the title, made free with `-2`, `-3`, …), the creator as the
 * author, and the given categories (the first becomes primary) and tags. 422 `E_POSTS_LIMIT` past
 * {@link MAX_SHOP_POSTS}.
 */
export async function createPost(ctx: HttpContext | null, input: CreatePostInput, actorId: number | null): Promise<ShopPost> {
    await lockPostCreation();
    if ((await postCount()) >= MAX_SHOP_POSTS) throw postsLimit(ctx);
    const titleFa = plain(ctx, input.title.fa, POST_FIELD_MAX.title, "title.fa");
    if (!titleFa) throw postTitleRequired(ctx);
    const categoryIds = input.category_ids ?? [];
    const tagIds = input.tag_ids ?? [];
    if (categoryIds.length > MAX_CATEGORIES_PER_POST) throw tooManyCategories(ctx);
    await assertRows("shop_post_categories", categoryIds, () => categoryNotFound(ctx));
    await assertRows("shop_post_tags", tagIds, () => tagNotFound(ctx));
    const slug = input.slug ? await assertSlugAvailable(ctx, input.slug, null) : await freePostSlugFrom(titleFa);
    const draft = emptyPostDocument();
    const now = DateTime.utc();
    let post: ShopPost;
    try {
        post = await ShopPost.create({
            slug,
            visible: false,
            authorUserId: actorId,
            primaryCategoryId: categoryIds[0] ?? null,
            coverMediaId: null,
            ogImageId: null,
            noindex: false,
            pinned: false,
            pinPosition: null,
            draft,
            draftRevision: 1,
            draftHash: postDocumentHash(draft),
            draftSavedAt: null,
            publishedVersionId: null,
            publishedAt: null,
            contentUpdatedAt: null,
            scheduledPublishAt: null,
            scheduledDocument: null,
            scheduledTitles: null,
            scheduledBy: null,
            readingMinutes: null,
            wordCount: null,
            deletedAt: null,
            createdBy: actorId,
            updatedBy: actorId,
            createdAt: now,
            updatedAt: now,
        });
    } catch (error) {
        if (isUniqueViolation(error)) throw postSlugTaken(ctx);
        throw error;
    }
    await insertSlug(ctx, Number(post.id), slug);
    await ShopPostTranslation.create({ postId: post.id, locale: "fa", title: titleFa });
    await linkTaxonomy(Number(post.id), categoryIds, tagIds);
    await loadPostDetail(post);
    return post;
}

/**
 * Makes `slug` (already checked free) the post's current slug (the caller row-locks it): every old
 * one keeps redirecting (an own old slug is reused), and past {@link POST_SLUG_HISTORY_MAX} old
 * slugs the oldest is deleted, which frees it. Returns the old slug.
 */
async function applyRename(ctx: HttpContext | null, post: ShopPost, slug: string): Promise<string> {
    const own = await ShopPostSlug.query()
        .where("tenant_id", tenant())
        .where("post_id", String(post.id))
        .where("slug", slug)
        .first();
    if (!own) await insertSlug(ctx, Number(post.id), slug);
    const previous = post.slug;
    post.slug = slug;
    try {
        await post.save();
    } catch (error) {
        if (isUniqueViolation(error)) throw postSlugTaken(ctx);
        throw error;
    }
    const history = await ShopPostSlug.query()
        .where("tenant_id", tenant())
        .where("post_id", String(post.id))
        .whereNot("slug", slug)
        .orderBy("created_at", "asc")
        .orderBy("id", "asc");
    const extra = history.length - POST_SLUG_HISTORY_MAX;
    if (extra > 0) {
        await ShopPostSlug.query()
            .whereIn(
                "id",
                history.slice(0, extra).map((row) => String(row.id)),
            )
            .delete();
    }
    return previous;
}

type LocaleText = { fa?: string | null; en?: string | null };

export interface UpdatePostInput {
    slug?: string;
    excerpt?: LocaleText;
    seo?: Partial<Record<Locale, { title?: string | null; description?: string | null }>>;
    focus_keyword?: LocaleText;
    cover_alt?: LocaleText;
    noindex?: boolean;
    cover_media_id?: number | null;
    og_image_id?: number | null;
    author_user_id?: number | null;
    primary_category_id?: number | null;
    category_ids?: number[];
    tag_ids?: number[];
    related_post_ids?: number[];
    pinned?: boolean;
    published_at?: string;
    comments_enabled?: boolean;
}

/** The per-locale columns a meta PATCH writes. */
interface TranslationMeta {
    excerpt: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
    focusKeyword: string | null;
    coverAlt: string | null;
}

function translationMeta(row: ShopPostTranslation | undefined): TranslationMeta {
    return {
        excerpt: row?.excerpt ?? null,
        seoTitle: row?.seoTitle ?? null,
        seoDescription: row?.seoDescription ?? null,
        focusKeyword: row?.focusKeyword ?? null,
        coverAlt: row?.coverAlt ?? null,
    };
}

/** The post's meta per {@link PostMetaField} (the audit row records each changed field's old and new value). */
export function postMetaSnapshot(
    post: ShopPost,
    taxonomy: { categoryIds: number[]; tagIds: number[] },
    relatedIds: readonly number[] = [],
): Record<PostMetaField, unknown> {
    const fa = translationMeta(translationOf(post, "fa"));
    const en = translationOf(post, "en") ? translationMeta(translationOf(post, "en")) : null;
    const id = (value: bigint | number | null) => (value === null ? null : Number(value));
    return {
        slug: post.slug,
        excerpt: { fa: fa.excerpt, en: en?.excerpt ?? null },
        seo: {
            fa: { title: fa.seoTitle, description: fa.seoDescription },
            en: en ? { title: en.seoTitle, description: en.seoDescription } : null,
        },
        focus_keyword: { fa: fa.focusKeyword, en: en?.focusKeyword ?? null },
        noindex: post.noindex,
        cover_media_id: id(post.coverMediaId),
        cover_alt: { fa: fa.coverAlt, en: en?.coverAlt ?? null },
        og_image_id: id(post.ogImageId),
        author_user_id: id(post.authorUserId),
        primary_category_id: id(post.primaryCategoryId),
        category_ids: taxonomy.categoryIds,
        tag_ids: taxonomy.tagIds,
        related_post_ids: [...relatedIds],
        pinned: post.pinned,
        published_at: post.publishedAt?.toUTC().toISO() ?? null,
        comments_enabled: post.commentsEnabled,
    };
}

const sameIds = (a: readonly number[], b: readonly number[]) =>
    a.length === b.length && [...a].sort((x, y) => x - y).every((value, index) => value === [...b].sort((x, y) => x - y)[index]);

/**
 * Applies a meta update (the caller row-locks the post). Everything is planned first: text is
 * cleaned, the slug, media, author, categories and tags are checked, the pin cap is checked, and
 * the §3.2.1 gate runs on the planned changes; only then is anything written. Values equal to what
 * is stored are no change, so a PATCH that repeats them returns an empty set (no audit, no bust).
 * English excerpt / SEO / keyword / alt are kept only while the post has an English draft title
 * (without one they are ignored).
 */
export async function updatePostMeta(
    ctx: HttpContext,
    post: ShopPost,
    input: UpdatePostInput,
    actorId: number | null,
): Promise<{
    changes: Set<PostMetaField>;
    previousSlug: string | null;
    before: Record<PostMetaField, unknown>;
    after: Record<PostMetaField, unknown>;
}> {
    const changes = new Set<PostMetaField>();
    const postId = Number(post.id);
    const taxonomy = (await taxonomyOf([postId])).get(postId)!;
    const related = (await relatedOf([postId])).get(postId) ?? [];
    const before = postMetaSnapshot(post, taxonomy, related);

    let nextSlug: string | null = null;
    if (input.slug !== undefined) {
        const slug = await assertSlugAvailable(ctx, input.slug, postId);
        if (slug !== post.slug) {
            nextSlug = slug;
            changes.add("slug");
        }
    }

    const text = (raw: string | null | undefined, current: string | null, max: number, field: string) => {
        if (raw === undefined) return current;
        if (raw === null) return null;
        return plain(ctx, raw, max, field) || null;
    };
    const nextMeta = new Map<Locale, TranslationMeta>();
    for (const locale of ["fa", "en"] as const) {
        const row = translationOf(post, locale);
        if (!row) continue;
        const current = translationMeta(row);
        const next: TranslationMeta = {
            excerpt: text(input.excerpt?.[locale], current.excerpt, POST_FIELD_MAX.excerpt, `excerpt.${locale}`),
            seoTitle: text(input.seo?.[locale]?.title, current.seoTitle, POST_FIELD_MAX.seoTitle, `seo.${locale}.title`),
            seoDescription: text(
                input.seo?.[locale]?.description,
                current.seoDescription,
                POST_FIELD_MAX.seoDescription,
                `seo.${locale}.description`,
            ),
            focusKeyword: text(
                input.focus_keyword?.[locale],
                current.focusKeyword,
                POST_FIELD_MAX.focusKeyword,
                `focus_keyword.${locale}`,
            ),
            coverAlt: text(input.cover_alt?.[locale], current.coverAlt, POST_FIELD_MAX.coverAlt, `cover_alt.${locale}`),
        };
        if (next.excerpt !== current.excerpt) changes.add("excerpt");
        if (next.seoTitle !== current.seoTitle || next.seoDescription !== current.seoDescription) changes.add("seo");
        if (next.focusKeyword !== current.focusKeyword) changes.add("focus_keyword");
        if (next.coverAlt !== current.coverAlt) changes.add("cover_alt");
        nextMeta.set(locale, next);
    }

    if (input.noindex !== undefined && input.noindex !== post.noindex) changes.add("noindex");
    if (input.comments_enabled !== undefined && input.comments_enabled !== post.commentsEnabled) changes.add("comments_enabled");

    const current = (value: bigint | number | null) => (value === null ? null : Number(value));
    for (const [field, column] of [
        ["cover_media_id", "coverMediaId"],
        ["og_image_id", "ogImageId"],
    ] as const) {
        const next = input[field];
        if (next === undefined || next === current(post[column])) continue;
        if (next !== null) await assertImage(ctx, next, field);
        changes.add(field);
    }
    if (input.author_user_id !== undefined && input.author_user_id !== current(post.authorUserId)) {
        if (input.author_user_id !== null) await assertAuthor(ctx, input.author_user_id);
        changes.add("author_user_id");
    }

    const nextCategories = [...(input.category_ids ?? taxonomy.categoryIds)];
    let nextPrimary = current(post.primaryCategoryId);
    if (input.primary_category_id !== undefined) nextPrimary = input.primary_category_id;
    else if (input.category_ids !== undefined && nextPrimary !== null && !nextCategories.includes(nextPrimary))
        nextPrimary = null;
    if (nextPrimary !== null && !nextCategories.includes(nextPrimary)) nextCategories.unshift(nextPrimary);
    if (nextCategories.length > MAX_CATEGORIES_PER_POST) throw tooManyCategories(ctx);
    if (!sameIds(nextCategories, taxonomy.categoryIds)) {
        const added = nextCategories.filter((id) => !taxonomy.categoryIds.includes(id));
        await assertRows("shop_post_categories", added, () =>
            categoryNotFound(ctx, input.category_ids === undefined ? "primary_category_id" : "category_ids"),
        );
        changes.add("category_ids");
    }
    if (nextPrimary !== current(post.primaryCategoryId)) changes.add("primary_category_id");

    const nextTags = input.tag_ids ?? taxonomy.tagIds;
    if (!sameIds(nextTags, taxonomy.tagIds)) {
        await assertRows(
            "shop_post_tags",
            nextTags.filter((id) => !taxonomy.tagIds.includes(id)),
            () => tagNotFound(ctx),
        );
        changes.add("tag_ids");
    }

    const nextRelated = input.related_post_ids ?? related;
    const sameOrder = nextRelated.length === related.length && nextRelated.every((id, index) => id === related[index]);
    if (!sameOrder) {
        if (nextRelated.includes(postId)) throw relatedPostInvalid(ctx);
        await assertRows("shop_posts", nextRelated, () => relatedPostInvalid(ctx));
        changes.add("related_post_ids");
    }

    if (input.pinned !== undefined && input.pinned !== post.pinned) {
        changes.add("pinned");
        if (input.pinned) {
            await lockPostPinning();
            if ((await pinnedPostCount()) >= MAX_PINNED_POSTS) throw pinLimit(ctx);
        }
    }

    const nextPublishedAt = plannedPublishedAt(ctx, post, input.published_at);
    if (nextPublishedAt !== null) changes.add("published_at");

    assertCanAffectLive(ctx, post, changes);
    if (changes.size === 0) return { changes, previousSlug: null, before, after: before };

    const previousSlug = nextSlug === null ? null : await applyRename(ctx, post, nextSlug);

    for (const [locale, next] of nextMeta) {
        const row = translationOf(post, locale)!;
        const was = translationMeta(row);
        if (Object.entries(next).every(([key, value]) => was[key as keyof TranslationMeta] === value)) continue;
        row.merge(next);
        await row.save();
    }

    if (input.noindex !== undefined) post.noindex = input.noindex;
    if (input.comments_enabled !== undefined) post.commentsEnabled = input.comments_enabled;
    if (changes.has("cover_media_id")) post.coverMediaId = input.cover_media_id ?? null;
    if (changes.has("og_image_id")) post.ogImageId = input.og_image_id ?? null;
    if (changes.has("author_user_id")) post.authorUserId = input.author_user_id ?? null;
    if (changes.has("primary_category_id")) post.primaryCategoryId = nextPrimary;

    const trx = currentTrx();
    if (changes.has("category_ids")) {
        const removed = taxonomy.categoryIds.filter((id) => !nextCategories.includes(id));
        if (removed.length > 0) {
            await trx
                .from("shop_post_category_links")
                .where("tenant_id", tenant())
                .where("post_id", postId)
                .whereIn("category_id", removed)
                .delete();
        }
        await linkTaxonomy(
            postId,
            nextCategories.filter((id) => !taxonomy.categoryIds.includes(id)),
            [],
        );
    }
    if (changes.has("tag_ids")) {
        const removed = taxonomy.tagIds.filter((id) => !nextTags.includes(id));
        if (removed.length > 0) {
            await trx
                .from("shop_post_tag_links")
                .where("tenant_id", tenant())
                .where("post_id", postId)
                .whereIn("tag_id", removed)
                .delete();
        }
        await linkTaxonomy(
            postId,
            [],
            nextTags.filter((id) => !taxonomy.tagIds.includes(id)),
        );
    }

    if (changes.has("related_post_ids")) await writeRelated(postId, nextRelated);

    if (nextPublishedAt !== null) post.publishedAt = nextPublishedAt;

    if (changes.has("pinned")) {
        post.pinned = input.pinned!;
        post.pinPosition = input.pinned ? await nextPinPosition() : null;
    }

    post.updatedBy = actorId;
    post.updatedAt = DateTime.utc();
    await post.save();
    await loadPostDetail(post);
    const after = postMetaSnapshot(
        post,
        {
            categoryIds: [...nextCategories].sort((a, b) => a - b),
            tagIds: [...nextTags].sort((a, b) => a - b),
        },
        nextRelated,
    );
    return { changes, previousSlug, before, after };
}

/**
 * The new first-publish date a meta PATCH asks for, or `null` when it asks for none or repeats the
 * stored one (to the second). Only a post that has been published has one to move (409
 * `E_POST_NEVER_PUBLISHED`), and only to now or earlier: a future time is a schedule (422).
 */
function plannedPublishedAt(ctx: HttpContext, post: ShopPost, raw: string | undefined): DateTime | null {
    if (raw === undefined) return null;
    const next = DateTime.fromISO(raw, { setZone: true });
    if (!next.isValid) throw publishedAtInvalid(ctx, "invalid");
    if (post.publishedAt === null) throw postNeverPublished(ctx);
    if (next.toMillis() > Date.now() + PUBLISHED_AT_CLOCK_SKEW_MS) throw publishedAtInvalid(ctx, "future");
    const seconds = (value: DateTime) => Math.floor(value.toMillis() / 1000);
    if (seconds(next) === seconds(post.publishedAt)) return null;
    return next.toUTC().startOf("second");
}

/** How far ahead of the server's clock a "now" from the admin may be (its clock can run a little fast). */
const PUBLISHED_AT_CLOCK_SKEW_MS = 60_000;

/** The rank after the last pinned post (a newly pinned post goes last). */
async function nextPinPosition(): Promise<number> {
    const row = (await currentTrx()
        .from("shop_posts")
        .where("tenant_id", tenant())
        .where("pinned", true)
        .max("pin_position as top")
        .first()) as { top: number | string | null } | null;
    return row?.top === null || row?.top === undefined ? 0 : Number(row.top) + 1;
}

/**
 * Shows or hides a published post on the storefront (the caller checked `posts.publish`). 409
 * `E_POST_TRASHED` in the trash, 409 `E_POST_NEVER_PUBLISHED` to show a post never published.
 * Returns whether anything changed (the same value is a no-op).
 */
export async function setPostVisible(
    ctx: HttpContext | null,
    post: ShopPost,
    visible: boolean,
    actorId: number | null,
): Promise<boolean> {
    if (post.deletedAt !== null) throw postTrashed(ctx);
    if (post.visible === visible) return false;
    if (visible && post.publishedVersionId === null) throw postNeverPublished(ctx);
    post.visible = visible;
    post.updatedBy = actorId;
    post.updatedAt = DateTime.utc();
    await post.save();
    return true;
}

/**
 * Files a post under one more category or tag (bulk `add_category` / `add_tag`): a live or
 * scheduled post needs `posts.publish` (§3.2.1), the per-post caps hold, and a post without a
 * primary category takes the new one as primary. Returns whether anything changed.
 */
export async function addPostTaxonomy(
    ctx: HttpContext,
    post: ShopPost,
    kind: "category" | "tag",
    targetId: number,
    actorId: number | null,
): Promise<boolean> {
    if (post.deletedAt !== null) throw postTrashed(ctx);
    const postId = Number(post.id);
    const taxonomy = (await taxonomyOf([postId])).get(postId)!;
    const current = kind === "category" ? taxonomy.categoryIds : taxonomy.tagIds;
    if (current.includes(targetId)) return false;
    assertCanAffectLive(ctx, post, [kind === "category" ? "category_ids" : "tag_ids"]);
    if (kind === "category" && current.length >= MAX_CATEGORIES_PER_POST) throw tooManyCategories(ctx);
    if (kind === "tag" && current.length >= MAX_TAGS_PER_POST) throw tooManyTags(ctx);
    if (kind === "category") {
        await linkTaxonomy(postId, [targetId], []);
        if (post.primaryCategoryId === null) post.primaryCategoryId = targetId;
    } else {
        await linkTaxonomy(postId, [], [targetId]);
    }
    post.updatedBy = actorId;
    post.updatedAt = DateTime.utc();
    await post.save();
    return true;
}

/** Whether `id` is a category (or tag) row of this shop. */
export async function taxonomyRowExists(kind: "category" | "tag", id: number): Promise<boolean> {
    const row = await currentTrx()
        .from(kind === "category" ? "shop_post_categories" : "shop_post_tags")
        .where("tenant_id", tenant())
        .where("id", id)
        .first();
    return Boolean(row);
}

/**
 * Moves a post to the trash (its slugs stay reserved; a scheduled publish is cancelled and the pin
 * dropped). A live or scheduled post needs `posts.publish` (§3.2.1). Returns whether anything changed.
 */
export async function trashPost(ctx: HttpContext, post: ShopPost, actorId: number | null): Promise<boolean> {
    if (post.deletedAt !== null) return false;
    assertCanAffectLive(ctx, post, ["trash"]);
    post.deletedAt = DateTime.utc();
    post.scheduledPublishAt = null;
    post.scheduledDocument = null;
    post.scheduledTitles = null;
    post.scheduledBy = null;
    post.pinned = false;
    post.pinPosition = null;
    post.updatedBy = actorId;
    await post.save();
    return true;
}

/**
 * Restores a trashed post to its previous state (visible and published as before, unpinned). A post
 * that comes back live is the trash action undone, so it needs `posts.publish` like trashing it.
 */
export async function restorePost(ctx: HttpContext, post: ShopPost, actorId: number | null): Promise<boolean> {
    if (post.deletedAt === null) return false;
    assertCanAffectLive(ctx, { isLiveAffecting: post.visible && post.publishedVersionId !== null }, ["trash"]);
    post.deletedAt = null;
    post.updatedBy = actorId;
    post.updatedAt = DateTime.utc();
    await post.save();
    return true;
}

export type PostReferenceSurface =
    | "design_draft"
    | "design_published"
    | "page_draft"
    | "page_published"
    | "page_scheduled"
    | "post_draft"
    | "post_published"
    | "post_scheduled";

export interface PostReference {
    surface: PostReferenceSurface;
    page_id: number | null;
    post_id: number | null;
    page_key: string | null;
    section_id: string | null;
    label: { fa: string; en?: string };
}

const REFERENCE_PATH = "$.** ? (@.kind == $kind && @.id == $id)";

/** The link kinds whose targets the blog owns: a post and a post category. */
export type BlogLinkKind = "post" | "post_category";

/** Whether any object inside `value` is a link value `{ kind, id }`. */
function holdsLink(value: unknown, kind: BlogLinkKind, id: number): boolean {
    if (Array.isArray(value)) return value.some((item) => holdsLink(item, kind, id));
    if (value === null || typeof value !== "object") return false;
    const record = value as Record<string, unknown>;
    if (record.kind === kind && Number(record.id) === id) return true;
    return Object.values(record).some((item) => holdsLink(item, kind, id));
}

/** The Composer sections of a design or page document that link to the target, with their scope. */
function linkingSections(document: unknown, kind: BlogLinkKind, id: number): { pageKey: string; sectionId: string }[] {
    const out: { pageKey: string; sectionId: string }[] = [];
    const scan = (pageKey: string, zones: unknown, zoneAsKey: boolean) => {
        if (!zones || typeof zones !== "object") return;
        for (const [zone, list] of Object.entries(zones as Record<string, unknown>)) {
            if (!Array.isArray(list)) continue;
            for (const section of list as Array<{ id?: unknown }>) {
                if (holdsLink(section, kind, id))
                    out.push({ pageKey: zoneAsKey ? zone : pageKey, sectionId: String(section.id ?? "") });
            }
        }
    };
    const doc = document as {
        site?: { zones?: unknown };
        pages?: Record<string, { zones?: unknown }>;
        page?: { zones?: unknown };
    };
    if (doc.site) scan(SITE_SCOPE, doc.site.zones, true);
    for (const [pageKey, composition] of Object.entries(doc.pages ?? {})) scan(pageKey, composition?.zones, false);
    if (doc.page) scan("content", doc.page.zones, false);
    return out;
}

function referenceLabel(key: "design_draft" | "design_published"): { fa: string; en: string } {
    return {
        fa: i18nManager.locale("fa").t(`messages.pages.references.${key}`, {}, key),
        en: i18nManager.locale("en").t(`messages.pages.references.${key}`, {}, key),
    };
}

/** `{ fa, en? }` draft titles per row id of a translations table. */
async function titlesBy(table: string, column: string, ids: number[]): Promise<Map<number, { fa: string; en?: string }>> {
    const titles = new Map<number, { fa: string; en?: string }>();
    if (ids.length === 0) return titles;
    const rows = (await currentTrx()
        .from(table)
        .where("tenant_id", tenant())
        .whereIn(column, ids)
        .select(column, "locale", "title")) as Array<Record<string, unknown>>;
    for (const row of rows) {
        const id = Number(row[column]);
        const entry = titles.get(id) ?? { fa: "" };
        if (row.locale === "fa") entry.fa = String(row.title ?? "");
        else if (row.title) entry.en = String(row.title);
        titles.set(id, entry);
    }
    return titles;
}

/**
 * Everything that links to the post: the main design's draft and live version, every (not trashed)
 * page's draft, live version and pending scheduled publish, and every other (not trashed) post's
 * draft, live version and scheduled snapshot. A permanent delete is refused while this is not
 * empty.
 */
export async function postReferences(postId: number): Promise<PostReference[]> {
    return blogLinkReferences("post", postId);
}

/**
 * Everything that links to a blog target (`{ kind, id }` link values): the main design's draft and
 * live version, every (not trashed) page's draft, live version and pending scheduled publish, and
 * every (not trashed) post's draft, live version and scheduled snapshot (a post never counts as
 * linking to itself). One `jsonb_path_exists` per source finds the documents; Composer sections are
 * named in memory, a post body is one reference per post.
 */
export async function blogLinkReferences(kind: BlogLinkKind, targetId: number): Promise<PostReference[]> {
    const trx = currentTrx();
    const vars = JSON.stringify({ kind, id: targetId });
    const where = (column: string) => [`jsonb_path_exists(${column}, ?::jsonpath, ?::jsonb)`, [REFERENCE_PATH, vars]] as const;
    const refs: PostReference[] = [];

    const designSources = [
        [
            "design_draft",
            trx.from("storefront_designs as d").where("d.tenant_id", tenant()).select("d.draft as document"),
            "d.draft",
        ],
        [
            "design_published",
            trx
                .from("storefront_designs as d")
                .join("storefront_design_versions as v", "v.id", "d.published_version_id")
                .where("d.tenant_id", tenant())
                .select("v.document as document"),
            "v.document",
        ],
    ] as const;
    for (const [surface, query, column] of designSources) {
        const [sql, bindings] = where(column);
        const rows = (await query.whereRaw(sql, [...bindings])) as Array<{ document: unknown }>;
        for (const row of rows) {
            for (const hit of linkingSections(row.document, kind, targetId)) {
                refs.push({
                    surface,
                    page_id: null,
                    post_id: null,
                    page_key: hit.pageKey,
                    section_id: hit.sectionId,
                    label: referenceLabel(surface),
                });
            }
        }
    }

    const pageRows: Array<[PostReferenceSurface, Array<{ id: number | string; document: unknown }>]> = [];
    for (const [surface, column, live] of [
        ["page_draft", "p.draft", false],
        ["page_published", "v.document", true],
        ["page_scheduled", "p.scheduled_document", false],
    ] as const) {
        const [sql, bindings] = where(column);
        const query = trx.from("shop_pages as p").where("p.tenant_id", tenant()).whereNull("p.deleted_at");
        if (live) query.join("shop_page_versions as v", "v.id", "p.published_version_id");
        if (surface === "page_scheduled") query.whereNotNull("p.scheduled_document");
        pageRows.push([surface, (await query.whereRaw(sql, [...bindings]).select("p.id", `${column} as document`)) as never]);
    }
    const pageTitles = await titlesBy("shop_page_translations", "page_id", [
        ...new Set(pageRows.flatMap(([, rows]) => rows.map((row) => Number(row.id)))),
    ]);
    for (const [surface, rows] of pageRows) {
        for (const row of rows) {
            for (const hit of linkingSections(row.document, kind, targetId)) {
                refs.push({
                    surface,
                    page_id: Number(row.id),
                    post_id: null,
                    page_key: hit.pageKey,
                    section_id: hit.sectionId,
                    label: pageTitles.get(Number(row.id)) ?? { fa: "" },
                });
            }
        }
    }

    refs.push(...(await postBodyReferences(kind, targetId)));
    return refs;
}

/**
 * The (not trashed) posts whose draft, live version or scheduled snapshot holds a link value
 * `{ kind, id }`, one reference per post and surface. Any link kind: blog targets, and a content
 * page (`shop_page`) a post body links to. A post never counts as linking to itself.
 */
export async function postBodyReferences(kind: string, targetId: number): Promise<PostReference[]> {
    const trx = currentTrx();
    const vars = JSON.stringify({ kind, id: targetId });
    const where = (column: string) => [`jsonb_path_exists(${column}, ?::jsonpath, ?::jsonb)`, [REFERENCE_PATH, vars]] as const;
    const refs: PostReference[] = [];
    const postRows: Array<[PostReferenceSurface, Array<{ id: number | string }>]> = [];
    for (const [surface, column, live] of [
        ["post_draft", "p.draft", false],
        ["post_published", "v.document", true],
        ["post_scheduled", "p.scheduled_document", false],
    ] as const) {
        const [sql, bindings] = where(column);
        const query = trx.from("shop_posts as p").where("p.tenant_id", tenant()).whereNull("p.deleted_at");
        if (kind === "post") query.whereNot("p.id", targetId);
        if (live) query.join("shop_post_versions as v", "v.id", "p.published_version_id");
        if (surface === "post_scheduled") query.whereNotNull("p.scheduled_document");
        postRows.push([surface, (await query.whereRaw(sql, [...bindings]).select("p.id")) as never]);
    }
    const postTitles = await titlesBy("shop_post_translations", "post_id", [
        ...new Set(postRows.flatMap(([, rows]) => rows.map((row) => Number(row.id)))),
    ]);
    for (const [surface, rows] of postRows) {
        for (const row of rows) {
            refs.push({
                surface,
                page_id: null,
                post_id: Number(row.id),
                page_key: null,
                section_id: null,
                label: postTitles.get(Number(row.id)) ?? { fa: "" },
            });
        }
    }
    return refs;
}

/**
 * Deletes a trashed, unreferenced post for good (slugs, translations, versions and taxonomy links
 * cascade, so every slug it held is free again). 409 `E_POST_NOT_TRASHED` / `E_POST_REFERENCED`.
 */
export async function destroyPost(ctx: HttpContext | null, post: ShopPost): Promise<void> {
    if (post.deletedAt === null) throw postNotTrashed(ctx);
    const references = await postReferences(Number(post.id));
    if (references.length > 0) throw postReferenced(ctx, references);
    await post.delete();
}

/**
 * Duplicates a post: the CURRENT draft and draft titles with "(کپی)" / "(copy)", the next free
 * slug, the excerpt, cover, categories, tags, author, `noindex` and the comments switch copied; SEO and the focus keyword
 * cleared; never published, hidden, not pinned.
 */
export async function duplicatePost(ctx: HttpContext | null, source: ShopPost, actorId: number | null): Promise<ShopPost> {
    await lockPostCreation();
    if ((await postCount()) >= MAX_SHOP_POSTS) throw postsLimit(ctx);
    const title = titleOf(source);
    const slug = await freePostSlugFrom(source.slug);
    const draft = structuredClone(source.draft) as PostDocument;
    const now = DateTime.utc();
    let post: ShopPost;
    try {
        post = await ShopPost.create({
            slug,
            visible: false,
            authorUserId: source.authorUserId,
            primaryCategoryId: source.primaryCategoryId,
            coverMediaId: source.coverMediaId,
            ogImageId: source.ogImageId,
            noindex: source.noindex,
            commentsEnabled: source.commentsEnabled,
            pinned: false,
            pinPosition: null,
            draft,
            draftRevision: 1,
            draftHash: postDocumentHash(draft),
            draftSavedAt: null,
            publishedVersionId: null,
            publishedAt: null,
            contentUpdatedAt: null,
            scheduledPublishAt: null,
            scheduledDocument: null,
            scheduledTitles: null,
            scheduledBy: null,
            readingMinutes: null,
            wordCount: null,
            deletedAt: null,
            createdBy: actorId,
            updatedBy: actorId,
            createdAt: now,
            updatedAt: now,
        });
    } catch (error) {
        if (isUniqueViolation(error)) throw postSlugTaken(ctx);
        throw error;
    }
    await insertSlug(ctx, Number(post.id), slug);
    for (const locale of ["fa", "en"] as const) {
        const row = translationOf(source, locale);
        const text = locale === "fa" ? title.fa : title.en;
        if (!row || !text) continue;
        await ShopPostTranslation.create({
            postId: post.id,
            locale,
            title: `${text} ${locale === "fa" ? "(کپی)" : "(copy)"}`.slice(0, POST_FIELD_MAX.title),
            excerpt: row.excerpt,
            coverAlt: row.coverAlt,
        });
    }
    const taxonomy = (await taxonomyOf([Number(source.id)])).get(Number(source.id))!;
    await linkTaxonomy(Number(post.id), taxonomy.categoryIds, taxonomy.tagIds);
    const related = (await relatedOf([Number(source.id)])).get(Number(source.id)) ?? [];
    await writeRelated(Number(post.id), related);
    await loadPostDetail(post);
    return post;
}

/** The live version's summary, when the post was ever published (needs {@link loadPostDetail}). */
export function liveVersionOf(post: ShopPost): ShopPostVersion | null {
    return (post.publishedVersion as ShopPostVersion | null | undefined) ?? null;
}

/** Audits a posts action (`entity_kind: shop_post`). */
export async function auditPost(
    ctx: HttpContext,
    action: string,
    postId: number | bigint | null,
    payload: Record<string, unknown>,
    actorUserId: number | null,
): Promise<void> {
    await recordAudit({ ctx, actorUserId, action, entityKind: "shop_post", entityId: postId, payload });
}
