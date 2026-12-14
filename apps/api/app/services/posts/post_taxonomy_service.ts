import type { HttpContext } from "@adonisjs/core/http";
import { checkPlainText } from "@raayti/composer";
import { POST_TAXONOMY_FIELD_MAX } from "@raayti/composer/post";
import { escapeLike, nextFreeSlug, normalizePageSlug, pageSlugProblem } from "@raayti/links";
import { DateTime } from "luxon";

import { can } from "#authz/capabilities";
import ShopPostCategory from "#models/shop_post_category";
import ShopPostCategorySlug from "#models/shop_post_category_slug";
import ShopPostCategoryTranslation from "#models/shop_post_category_translation";
import ShopPostTag from "#models/shop_post_tag";
import ShopPostTagTranslation from "#models/shop_post_tag_translation";
import { recordAudit } from "#services/admin_audit_log_service";
import { isUniqueViolation } from "#services/pages/page_rules";
import {
    categoryCycle,
    categoryDepth,
    categoryLimit,
    categoryNotFound,
    categoryReferenced,
    MAX_CATEGORY_DEPTH,
    MAX_POST_CATEGORIES,
    MAX_POST_TAGS_PER_SHOP,
    POST_SLUG_HISTORY_MAX,
    postCategoryMissing,
    publishCapabilityRequired,
    postTagMissing,
    postTextInvalid,
    tagLimit,
    tagMergeSelf,
    tagNameTaken,
    tagNotFound,
    taxonomySlugInvalid,
    taxonomySlugTaken,
} from "#services/posts/post_rules";
import { assertImage, blogLinkReferences, type PostReference } from "#services/posts/post_service";
import { type CategoryReorderResult, ReorderInvalidParentError, reorderTreeChildren } from "#services/reorder_service";
import { foldSql } from "#services/search/fold_sql";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The blog's taxonomy (blog spec §3.4): categories, a tree of at most {@link MAX_CATEGORY_DEPTH}
 * levels whose sibling order is written only by drag-and-drop reorder, with names, descriptions and
 * SEO per locale and a slug history; and tags, flat, deduplicated by their folded Persian name
 * («كتاب» and «کتاب» are one tag), merged rather than renamed into each other. Slugs follow the
 * page-slug rules (`/blog/category/{slug}`, `/blog/tag/{slug}`). Every query rides the request
 * transaction (RLS) and filters on the tenant explicitly on top.
 */

const tenant = () => String(currentTenantId());

/**
 * Deleting a category or tag, or merging a tag away, takes it off every post it is on. On a live or
 * scheduled post that is the same change as removing it in `PATCH /posts/:id` (`category_ids` /
 * `tag_ids`, §3.2.1), so it needs `posts.publish`: without it, 403 `E_FORBIDDEN_CAPABILITY` while
 * any live or scheduled post carries the term. Renaming a term, changing its slug (the old one
 * redirects) and reordering the tree are shop-level taxonomy edits, open to `content.manage` (D8).
 */
export async function assertCanDetachTerm(ctx: HttpContext, kind: "category" | "tag", id: number): Promise<void> {
    if (can(ctx.auth.getUserOrFail().role, "posts.publish")) return;
    const [links, column] = kind === "category" ? ["shop_post_category_links", "category_id"] : ["shop_post_tag_links", "tag_id"];
    const live = await currentTrx()
        .from(`${links} as l`)
        .join("shop_posts as p", (join) => join.on("p.id", "l.post_id").andOn("p.tenant_id", "l.tenant_id"))
        .where("l.tenant_id", tenant())
        .where(`l.${column}`, id)
        .whereNull("p.deleted_at")
        .where((query) =>
            query
                .where((visible) => visible.where("p.visible", true).whereNotNull("p.published_version_id"))
                .orWhereNotNull("p.scheduled_publish_at"),
        )
        .select("l.post_id")
        .first();
    if (live) throw publishCapabilityRequired(ctx, [kind === "category" ? "category_ids" : "tag_ids"]);
}

type Locale = "fa" | "en";
type LocaleText = { fa?: string | null; en?: string | null };
type SeoInput = Partial<Record<Locale, { title?: string | null; description?: string | null } | undefined>>;

/** Collapses runs of whitespace: names compare and store in one spacing. */
function oneSpaced(value: string): string {
    return value.replace(/\s+/g, " ").trim();
}

/** A one-line text without markup or bidi overrides (`null` for empty). */
function plain(ctx: HttpContext | null, raw: string | null | undefined, maxLength: number, field: string): string | null {
    if (raw === null || raw === undefined) return null;
    const trimmed = oneSpaced(raw);
    if (trimmed === "") return null;
    const result = checkPlainText(trimmed, { maxLength });
    if (!result.ok) throw postTextInvalid(ctx, result.code, field);
    return result.value;
}

/** Holds a per-shop advisory lock for the rest of the request transaction (create caps). */
async function lockCreation(scope: "shop_post_categories" | "shop_post_tags"): Promise<void> {
    await currentTrx().rawQuery(`select pg_advisory_xact_lock(hashtextextended('raayti.${scope}.create:' || ?::text, 0))`, [
        tenant(),
    ]);
}

/**
 * Serializes every write to the shop's category tree (create, reorder, delete) for the rest of the
 * request transaction: each checks cycles, depth and the cap against a fresh read, so two
 * concurrent drops can never commit a cycle or a tree past {@link MAX_CATEGORY_DEPTH} together.
 * The same lock `createCategory` takes; reentrant within one transaction. Take it before any row
 * lock on a category, so the order is always the same.
 */
export async function lockCategoryTree(): Promise<void> {
    await lockCreation("shop_post_categories");
}

/** The storefront path of a category slug, encoded once. */
export function categoryPath(slug: string): string {
    return `/blog/category/${encodeURIComponent(slug)}`;
}

/** The storefront path of a tag slug, encoded once. */
export function tagPath(slug: string): string {
    return `/blog/tag/${encodeURIComponent(slug)}`;
}

/** The normalized slug, or 422 when it breaks the page-slug shape (reserved words included). */
function normalizedSlug(ctx: HttpContext | null, raw: string, kind: "category" | "tag"): string {
    const slug = normalizePageSlug(raw);
    if (pageSlugProblem(slug) !== null) throw taxonomySlugInvalid(ctx, kind);
    return slug;
}

/** A free slug from `base` among `taken` (the base falls back to the kind's word when it is empty). */
function freeSlug(base: string, fallback: string, taken: ReadonlySet<string>): string {
    const root = normalizePageSlug(base);
    const start = pageSlugProblem(root) === null ? root : root ? `${fallback}-${root}`.slice(0, 80) : fallback;
    return nextFreeSlug(start, (slug) => taken.has(slug) || pageSlugProblem(slug) !== null);
}

async function slugsLike(table: string, base: string): Promise<Set<string>> {
    const root = normalizePageSlug(base).slice(0, 60);
    const rows = (await currentTrx()
        .from(table)
        .where("tenant_id", tenant())
        .whereRaw("slug like ? escape '\\'", [`${escapeLike(root)}%`])
        .select("slug")) as Array<{ slug: string }>;
    return new Set(rows.map((row) => row.slug));
}

/** The translation of `locale`, if any. */
export function categoryTranslation(category: ShopPostCategory, locale: Locale): ShopPostCategoryTranslation | undefined {
    return (category.translations as ShopPostCategoryTranslation[] | undefined)?.find((row) => row.locale === locale);
}

/** The translation of `locale`, if any. */
export function tagTranslation(tag: ShopPostTag, locale: Locale): ShopPostTagTranslation | undefined {
    return (tag.translations as ShopPostTagTranslation[] | undefined)?.find((row) => row.locale === locale);
}

/** Every category of the shop with its translations, roots first, siblings by position. */
export async function loadCategories(): Promise<ShopPostCategory[]> {
    return ShopPostCategory.query()
        .where("tenant_id", tenant())
        .preload("translations")
        .orderBy("position", "asc")
        .orderBy("id", "asc");
}

/** The rows in tree order (depth-first, siblings by position) with each one's level (a root is 1). */
export function treeOrder(rows: ShopPostCategory[]): Array<{ category: ShopPostCategory; depth: number }> {
    const children = new Map<number | null, ShopPostCategory[]>();
    for (const row of rows) {
        const parent = row.parentId === null ? null : Number(row.parentId);
        children.set(parent, [...(children.get(parent) ?? []), row]);
    }
    const out: Array<{ category: ShopPostCategory; depth: number }> = [];
    const walk = (parent: number | null, depth: number) => {
        for (const row of children.get(parent) ?? []) {
            out.push({ category: row, depth });
            walk(Number(row.id), depth + 1);
        }
    };
    walk(null, 1);
    return out;
}

/** Posts outside the trash per category. */
export async function categoryPostCounts(): Promise<Map<number, number>> {
    const rows = (await currentTrx()
        .from("shop_post_category_links as l")
        .join("shop_posts as p", "p.id", "l.post_id")
        .where("l.tenant_id", tenant())
        .whereNull("p.deleted_at")
        .groupBy("l.category_id")
        .select("l.category_id")
        .count("* as total")) as Array<{ category_id: number | string; total: number | string }>;
    return new Map(rows.map((row) => [Number(row.category_id), Number(row.total)]));
}

/** Old slugs per category, newest first (current slugs excluded). */
export async function categoryOldSlugs(categories: ShopPostCategory[]): Promise<Map<number, string[]>> {
    const out = new Map<number, string[]>(categories.map((row) => [Number(row.id), []]));
    if (categories.length === 0) return out;
    const current = new Map(categories.map((row) => [Number(row.id), row.slug]));
    const rows = await ShopPostCategorySlug.query()
        .where("tenant_id", tenant())
        .whereIn(
            "category_id",
            categories.map((row) => String(row.id)),
        )
        .orderBy("created_at", "desc")
        .orderBy("id", "desc");
    for (const row of rows) {
        const id = Number(row.categoryId);
        if (current.get(id) !== row.slug) out.get(id)?.push(row.slug);
    }
    return out;
}

/** A category of this shop with its translations; 404 `E_POST_CATEGORY_NOT_FOUND`. */
export async function findCategory(
    ctx: HttpContext | null,
    id: unknown,
    options: { lock?: boolean } = {},
): Promise<ShopPostCategory> {
    const numeric = Number(id);
    if (!Number.isSafeInteger(numeric) || numeric <= 0) throw postCategoryMissing(ctx);
    const query = ShopPostCategory.query().where("id", numeric).where("tenant_id", tenant());
    if (options.lock) query.forUpdate();
    const category = await query.first();
    if (!category) throw postCategoryMissing(ctx);
    await category.load("translations");
    return category;
}

/** The level of `id` in the tree (a root is 1). */
function depthIn(rows: ShopPostCategory[], id: number): number {
    const byId = new Map(rows.map((row) => [Number(row.id), row]));
    let depth = 0;
    for (let cursor: number | null = id; cursor !== null && depth <= rows.length;) {
        depth += 1;
        const row = byId.get(cursor);
        cursor = row?.parentId === null || row === undefined ? null : Number(row.parentId);
    }
    return depth;
}

export interface CategoryInput {
    name?: { fa?: string; en?: string | null };
    slug?: string | null;
    parent_id?: number | null;
    description?: LocaleText;
    seo?: SeoInput;
    cover_media_id?: number | null;
    noindex?: boolean;
}

/** What a category's translations say, per locale (`null` = no row). */
interface CategoryTexts {
    name: string;
    description: string | null;
    seo_title: string | null;
    seo_description: string | null;
}

function textsOf(row: ShopPostCategoryTranslation | undefined): CategoryTexts | null {
    if (!row) return null;
    return {
        name: row.name,
        description: row.description ?? null,
        seo_title: row.seoTitle ?? null,
        seo_description: row.seoDescription ?? null,
    };
}

/**
 * The translations a write leaves, per locale. `fa` always exists. An English name creates or
 * keeps the `en` row; an empty English name removes it; English description and SEO are kept only
 * with an English name (the posts precedent).
 */
function nextTexts(
    ctx: HttpContext | null,
    current: Record<Locale, CategoryTexts | null>,
    input: CategoryInput,
): Record<Locale, CategoryTexts | null> {
    const out: Record<Locale, CategoryTexts | null> = { fa: null, en: null };
    for (const locale of ["fa", "en"] as const) {
        const was = current[locale];
        let name = was?.name ?? null;
        if (input.name && input.name[locale] !== undefined) {
            name = plain(ctx, input.name[locale], POST_TAXONOMY_FIELD_MAX.categoryName, `name.${locale}`);
        }
        if (name === null) continue;
        const pick = <T>(value: T | undefined, fallback: T): T => (value === undefined ? fallback : value);
        const description = pick(input.description?.[locale], was?.description ?? null);
        const seo = input.seo?.[locale];
        out[locale] = {
            name,
            description: plain(ctx, description, POST_TAXONOMY_FIELD_MAX.categoryDescription, `description.${locale}`),
            seo_title: plain(
                ctx,
                pick(seo?.title, was?.seo_title ?? null),
                POST_TAXONOMY_FIELD_MAX.seoTitle,
                `seo.${locale}.title`,
            ),
            seo_description: plain(
                ctx,
                pick(seo?.description, was?.seo_description ?? null),
                POST_TAXONOMY_FIELD_MAX.seoDescription,
                `seo.${locale}.description`,
            ),
        };
    }
    return out;
}

async function writeCategoryTexts(
    category: ShopPostCategory,
    current: Record<Locale, CategoryTexts | null>,
    next: Record<Locale, CategoryTexts | null>,
): Promise<void> {
    for (const locale of ["fa", "en"] as const) {
        const was = current[locale];
        const now = next[locale];
        if (JSON.stringify(was) === JSON.stringify(now)) continue;
        const row = categoryTranslation(category, locale);
        if (now === null) {
            await row?.delete();
            continue;
        }
        const values = {
            name: now.name,
            description: now.description,
            seoTitle: now.seo_title,
            seoDescription: now.seo_description,
        };
        if (row) {
            row.merge(values);
            await row.save();
        } else {
            await ShopPostCategoryTranslation.create({ categoryId: category.id, locale, ...values });
        }
    }
}

/** Whether `slug` is free for `categoryId` (a new one without it): no other category had it. */
async function categorySlugFree(slug: string, categoryId: number | null): Promise<boolean> {
    const row = await ShopPostCategorySlug.query().where("tenant_id", tenant()).where("slug", slug).first();
    return !row || (categoryId !== null && Number(row.categoryId) === categoryId);
}

async function insertCategorySlug(ctx: HttpContext | null, categoryId: number, slug: string): Promise<void> {
    try {
        await ShopPostCategorySlug.create({ categoryId, slug, createdAt: DateTime.utc() });
    } catch (error) {
        if (isUniqueViolation(error)) throw taxonomySlugTaken(ctx, "category");
        throw error;
    }
}

/**
 * Creates a category at the end of its parent's children. 422 `E_POST_CATEGORY_LIMIT` past
 * {@link MAX_POST_CATEGORIES}, `E_POST_CATEGORY_DEPTH` below the deepest level, field errors for the
 * slug, the parent and the cover.
 */
export async function createCategory(ctx: HttpContext | null, input: CategoryInput): Promise<ShopPostCategory> {
    await lockCreation("shop_post_categories");
    const rows = await loadCategories();
    if (rows.length >= MAX_POST_CATEGORIES) throw categoryLimit(ctx);
    const parentId = input.parent_id ?? null;
    if (parentId !== null) {
        if (!rows.some((row) => Number(row.id) === parentId)) throw categoryNotFound(ctx, "parent_id");
        if (depthIn(rows, parentId) + 1 > MAX_CATEGORY_DEPTH) throw categoryDepth(ctx);
    }
    if (input.cover_media_id !== undefined && input.cover_media_id !== null)
        await assertImage(ctx, input.cover_media_id, "cover_media_id");
    const texts = nextTexts(ctx, { fa: null, en: null }, input);
    if (!texts.fa) throw postTextInvalid(ctx, "required", "name.fa");

    let slug: string;
    if (input.slug) {
        slug = normalizedSlug(ctx, input.slug, "category");
        if (!(await categorySlugFree(slug, null))) throw taxonomySlugTaken(ctx, "category");
    } else {
        slug = freeSlug(texts.fa.name, "category", await slugsLike("shop_post_category_slugs", texts.fa.name));
    }

    const siblings = rows.filter((row) => (row.parentId === null ? null : Number(row.parentId)) === parentId);
    const position = siblings.length === 0 ? 0 : Math.max(...siblings.map((row) => row.position)) + 1;
    let category: ShopPostCategory;
    try {
        category = await ShopPostCategory.create({
            slug,
            parentId,
            position,
            coverMediaId: input.cover_media_id ?? null,
            noindex: input.noindex ?? false,
        });
    } catch (error) {
        if (isUniqueViolation(error)) throw taxonomySlugTaken(ctx, "category");
        throw error;
    }
    await insertCategorySlug(ctx, Number(category.id), slug);
    await writeCategoryTexts(category, { fa: null, en: null }, texts);
    await category.load("translations");
    return category;
}

/** The comparable state of a category, by wire field (audit before / after, no-op detection). */
export function categorySnapshot(category: ShopPostCategory) {
    const fa = textsOf(categoryTranslation(category, "fa"));
    const en = textsOf(categoryTranslation(category, "en"));
    return {
        name: { fa: fa?.name ?? "", en: en?.name ?? null },
        slug: category.slug,
        description: { fa: fa?.description ?? null, en: en?.description ?? null },
        seo: {
            fa: { title: fa?.seo_title ?? null, description: fa?.seo_description ?? null },
            en: { title: en?.seo_title ?? null, description: en?.seo_description ?? null },
        },
        cover_media_id: category.coverMediaId === null ? null : Number(category.coverMediaId),
        noindex: category.noindex,
    };
}

export type CategorySnapshot = ReturnType<typeof categorySnapshot>;

/**
 * Applies a PATCH: names, slug (old slugs keep redirecting, at most {@link POST_SLUG_HISTORY_MAX}),
 * description, SEO, cover and `noindex`. Repeating the stored values changes nothing.
 */
export async function updateCategory(
    ctx: HttpContext | null,
    category: ShopPostCategory,
    input: CategoryInput,
): Promise<{
    changes: Set<keyof CategorySnapshot>;
    before: CategorySnapshot;
    after: CategorySnapshot;
    previousSlug: string | null;
}> {
    const before = categorySnapshot(category);
    const current = {
        fa: textsOf(categoryTranslation(category, "fa")),
        en: textsOf(categoryTranslation(category, "en")),
    };
    const texts = nextTexts(ctx, current, input);
    if (!texts.fa) throw postTextInvalid(ctx, "required", "name.fa");

    let nextSlug: string | null = null;
    if (input.slug !== undefined && input.slug !== null) {
        const slug = normalizedSlug(ctx, input.slug, "category");
        if (slug !== category.slug) {
            if (!(await categorySlugFree(slug, Number(category.id)))) throw taxonomySlugTaken(ctx, "category");
            nextSlug = slug;
        }
    }
    const nextCover = input.cover_media_id === undefined ? before.cover_media_id : input.cover_media_id;
    if (nextCover !== null && nextCover !== before.cover_media_id) await assertImage(ctx, nextCover, "cover_media_id");

    await writeCategoryTexts(category, current, texts);
    let previousSlug: string | null = null;
    if (nextSlug !== null) {
        previousSlug = category.slug;
        const own = await ShopPostCategorySlug.query()
            .where("tenant_id", tenant())
            .where("category_id", String(category.id))
            .where("slug", nextSlug)
            .first();
        if (!own) await insertCategorySlug(ctx, Number(category.id), nextSlug);
        category.slug = nextSlug;
    }
    if (nextCover !== before.cover_media_id) category.coverMediaId = nextCover;
    if (input.noindex !== undefined) category.noindex = input.noindex;
    if (category.$isDirty) {
        try {
            await category.save();
        } catch (error) {
            if (isUniqueViolation(error)) throw taxonomySlugTaken(ctx, "category");
            throw error;
        }
    }
    if (nextSlug !== null) {
        const history = await ShopPostCategorySlug.query()
            .where("tenant_id", tenant())
            .where("category_id", String(category.id))
            .whereNot("slug", nextSlug)
            .orderBy("created_at", "asc")
            .orderBy("id", "asc");
        const extra = history.length - POST_SLUG_HISTORY_MAX;
        if (extra > 0)
            await ShopPostCategorySlug.query()
                .whereIn(
                    "id",
                    history.slice(0, extra).map((row) => String(row.id)),
                )
                .delete();
    }
    await category.load("translations");
    const after = categorySnapshot(category);
    const changes = new Set(
        (Object.keys(before) as Array<keyof CategorySnapshot>).filter(
            (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
        ),
    );
    if (changes.size > 0 && !changes.has("slug") && !changes.has("cover_media_id") && !changes.has("noindex")) {
        category.updatedAt = DateTime.utc();
        await category.save();
    }
    return { changes, before, after, previousSlug };
}

/**
 * Deletes a category: refused (409 `E_POST_CATEGORY_REFERENCED`) while a link points at it. Its
 * children take its place among its siblings (in order, one level up), its posts lose it, and a
 * post that had it as primary falls back to its lowest-id remaining category. Runs under
 * {@link lockCategoryTree} (the caller takes it before locking the category row).
 */
export async function deleteCategory(
    ctx: HttpContext | null,
    category: ShopPostCategory,
): Promise<{ lifted: number[]; posts: number; references: PostReference[] }> {
    await lockCategoryTree();
    const id = Number(category.id);
    const references = await blogLinkReferences("post_category", id);
    if (references.length > 0) throw categoryReferenced(ctx, references);
    const trx = currentTrx();
    const rows = await loadCategories();
    const parentId = category.parentId === null ? null : Number(category.parentId);
    const parentOf = (row: ShopPostCategory) => (row.parentId === null ? null : Number(row.parentId));
    const siblings = rows.filter((row) => parentOf(row) === parentId);
    const children = rows.filter((row) => parentOf(row) === id);
    const order = siblings.flatMap((row) => (Number(row.id) === id ? children : [row]));
    for (const [index, row] of order.entries()) {
        if (parentOf(row) === parentId && row.position === index) continue;
        await trx
            .from("shop_post_categories")
            .where("tenant_id", tenant())
            .where("id", Number(row.id))
            .update({ parent_id: parentId, position: index });
    }
    const linked = (await trx
        .from("shop_post_category_links")
        .where("tenant_id", tenant())
        .where("category_id", id)
        .count("* as total")) as Array<{ total: number | string }>;
    await trx.rawQuery(
        `update shop_posts p set primary_category_id = (
            select min(l.category_id) from shop_post_category_links l
            where l.tenant_id = p.tenant_id and l.post_id = p.id and l.category_id <> ?
        ) where p.tenant_id = ? and p.primary_category_id = ?`,
        [id, tenant(), id],
    );
    await category.delete();
    return { lifted: children.map((row) => Number(row.id)), posts: Number(linked[0]?.total ?? 0), references };
}

/**
 * One drop in the category tree (the product category payload): `ids` is the full child list of
 * `parentId` in its new order, a category dragged in from elsewhere included. 422
 * `E_POST_CATEGORY_CYCLE`, `E_POST_CATEGORY_DEPTH` (past {@link MAX_CATEGORY_DEPTH}) and
 * `E_POST_CATEGORY_NOT_FOUND` on the parent; a list that is not the sibling set throws the shared
 * `reorder.mismatch` (`withReorderErrors`). Runs under {@link lockCategoryTree}.
 */
export async function reorderCategories(
    ctx: HttpContext | null,
    parentId: number | null,
    ids: readonly number[],
): Promise<CategoryReorderResult> {
    await lockCategoryTree();
    try {
        return await reorderTreeChildren(
            { model: ShopPostCategory, rankAttribute: "position", maxDepth: MAX_CATEGORY_DEPTH },
            parentId,
            ids,
        );
    } catch (error) {
        if (error instanceof ReorderInvalidParentError) {
            if (error.reason === "cycle") throw categoryCycle(ctx);
            if (error.reason === "depth") throw categoryDepth(ctx, "ids");
            throw categoryNotFound(ctx, "parent_id");
        }
        throw error;
    }
}

/** A tag of this shop with its translations; 404 `E_POST_TAG_NOT_FOUND`. */
export async function findTag(ctx: HttpContext | null, id: unknown, options: { lock?: boolean } = {}): Promise<ShopPostTag> {
    const numeric = Number(id);
    if (!Number.isSafeInteger(numeric) || numeric <= 0) throw postTagMissing(ctx);
    const query = ShopPostTag.query().where("id", numeric).where("tenant_id", tenant());
    if (options.lock) query.forUpdate();
    const tag = await query.first();
    if (!tag) throw postTagMissing(ctx);
    await tag.load("translations");
    return tag;
}

/** Posts outside the trash per tag (only the given tags). */
export async function tagPostCounts(ids: readonly number[]): Promise<Map<number, number>> {
    const out = new Map<number, number>(ids.map((id) => [id, 0]));
    if (ids.length === 0) return out;
    const rows = (await currentTrx()
        .from("shop_post_tag_links as l")
        .join("shop_posts as p", "p.id", "l.post_id")
        .where("l.tenant_id", tenant())
        .whereIn("l.tag_id", [...ids])
        .whereNull("p.deleted_at")
        .groupBy("l.tag_id")
        .select("l.tag_id")
        .count("* as total")) as Array<{ tag_id: number | string; total: number | string }>;
    for (const row of rows) out.set(Number(row.tag_id), Number(row.total));
    return out;
}

/**
 * The tag whose Persian name equals `name` once both are folded (Arabic yeh / kaf, digits, ZWNJ,
 * diacritics, case), other than `exceptId`.
 */
async function foldedTwin(name: string, exceptId: number | null): Promise<number | null> {
    const query = currentTrx()
        .from("shop_post_tag_translations as t")
        .where("t.tenant_id", tenant())
        .where("t.locale", "fa")
        .whereRaw(`${foldSql("t.name")} = ${foldSql("?::text")}`, [name])
        .select("t.tag_id");
    if (exceptId !== null) query.whereNot("t.tag_id", exceptId);
    const row = (await query.first()) as { tag_id: number | string } | null | undefined;
    return row ? Number(row.tag_id) : null;
}

export interface TagInput {
    name?: { fa?: string; en?: string | null };
    slug?: string | null;
}

async function writeTagName(tag: ShopPostTag, locale: Locale, name: string | null): Promise<void> {
    const row = tagTranslation(tag, locale);
    if (name === null) {
        await row?.delete();
        return;
    }
    if (row) {
        if (row.name === name) return;
        row.name = name;
        await row.save();
    } else {
        await ShopPostTagTranslation.create({ tagId: tag.id, locale, name });
    }
}

/**
 * Creates a tag, or answers the existing one whose Persian name folds to the same text (`created:
 * false`, nothing written). 422 `E_POST_TAG_LIMIT` past {@link MAX_POST_TAGS_PER_SHOP}.
 */
export async function createTag(ctx: HttpContext | null, input: TagInput): Promise<{ tag: ShopPostTag; created: boolean }> {
    const fa = plain(ctx, input.name?.fa, POST_TAXONOMY_FIELD_MAX.tagName, "name.fa");
    if (fa === null) throw postTextInvalid(ctx, "required", "name.fa");
    const en = plain(ctx, input.name?.en, POST_TAXONOMY_FIELD_MAX.tagName, "name.en");
    await lockCreation("shop_post_tags");
    const twin = await foldedTwin(fa, null);
    if (twin !== null) return { tag: await findTag(ctx, twin), created: false };
    const count = await ShopPostTag.query().where("tenant_id", tenant()).count("* as total").first();
    if (Number(count?.$extras.total ?? 0) >= MAX_POST_TAGS_PER_SHOP) throw tagLimit(ctx);

    let slug: string;
    if (input.slug) {
        slug = normalizedSlug(ctx, input.slug, "tag");
        if (await ShopPostTag.query().where("tenant_id", tenant()).where("slug", slug).first())
            throw taxonomySlugTaken(ctx, "tag");
    } else {
        slug = freeSlug(fa, "tag", await slugsLike("shop_post_tags", fa));
    }
    let tag: ShopPostTag;
    try {
        tag = await ShopPostTag.create({ slug });
    } catch (error) {
        if (isUniqueViolation(error)) throw taxonomySlugTaken(ctx, "tag");
        throw error;
    }
    await ShopPostTagTranslation.create({ tagId: tag.id, locale: "fa", name: fa });
    if (en !== null) await ShopPostTagTranslation.create({ tagId: tag.id, locale: "en", name: en });
    await tag.load("translations");
    return { tag, created: true };
}

/** The comparable state of a tag, by wire field. */
export function tagSnapshot(tag: ShopPostTag) {
    return {
        name: { fa: tagTranslation(tag, "fa")?.name ?? "", en: tagTranslation(tag, "en")?.name ?? null },
        slug: tag.slug,
    };
}

export type TagSnapshot = ReturnType<typeof tagSnapshot>;

/**
 * Renames a tag or changes its slug (no history: old tag URLs 404). A Persian name another tag
 * already has (folded) is 422 `E_POST_TAG_NAME_TAKEN` with that tag's id: merge instead.
 */
export async function updateTag(
    ctx: HttpContext | null,
    tag: ShopPostTag,
    input: TagInput,
): Promise<{ changes: Set<keyof TagSnapshot>; before: TagSnapshot; after: TagSnapshot }> {
    const before = tagSnapshot(tag);
    let fa = before.name.fa;
    if (input.name?.fa !== undefined) {
        const next = plain(ctx, input.name.fa, POST_TAXONOMY_FIELD_MAX.tagName, "name.fa");
        if (next === null) throw postTextInvalid(ctx, "required", "name.fa");
        fa = next;
    }
    const en =
        input.name?.en === undefined ? before.name.en : plain(ctx, input.name.en, POST_TAXONOMY_FIELD_MAX.tagName, "name.en");
    if (fa !== before.name.fa) {
        const twin = await foldedTwin(fa, Number(tag.id));
        if (twin !== null) throw tagNameTaken(ctx, twin);
    }
    let slug = tag.slug;
    if (input.slug !== undefined && input.slug !== null) {
        slug = normalizedSlug(ctx, input.slug, "tag");
        if (
            slug !== tag.slug &&
            (await ShopPostTag.query().where("tenant_id", tenant()).where("slug", slug).whereNot("id", String(tag.id)).first())
        )
            throw taxonomySlugTaken(ctx, "tag");
    }
    await writeTagName(tag, "fa", fa);
    await writeTagName(tag, "en", en);
    if (slug !== tag.slug) {
        tag.slug = slug;
        try {
            await tag.save();
        } catch (error) {
            if (isUniqueViolation(error)) throw taxonomySlugTaken(ctx, "tag");
            throw error;
        }
    }
    await tag.load("translations");
    const after = tagSnapshot(tag);
    const changes = new Set(
        (Object.keys(before) as Array<keyof TagSnapshot>).filter(
            (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
        ),
    );
    if (changes.size > 0 && !tag.$isDirty) {
        tag.updatedAt = DateTime.utc();
        await tag.save();
    }
    return { changes, before, after };
}

/**
 * Merges `source` into the tag `intoId`: every post of the source gets the target (once), then the
 * source is deleted. 422 `E_POST_TAG_MERGE_SELF` / `E_POST_TAG_NOT_FOUND` on `into_id`. Returns the
 * target and how many posts it gained.
 */
export async function mergeTag(
    ctx: HttpContext | null,
    source: ShopPostTag,
    intoId: number,
): Promise<{ into: ShopPostTag; moved: number }> {
    if (intoId === Number(source.id)) throw tagMergeSelf(ctx);
    const into = await ShopPostTag.query().where("id", intoId).where("tenant_id", tenant()).forUpdate().first();
    if (!into) throw tagNotFound(ctx, "into_id");
    const result = (await currentTrx().rawQuery(
        `insert into shop_post_tag_links (tenant_id, post_id, tag_id)
         select tenant_id, post_id, ? from shop_post_tag_links where tenant_id = ? and tag_id = ?
         on conflict do nothing`,
        [intoId, tenant(), Number(source.id)],
    )) as { rowCount?: number };
    await source.delete();
    into.updatedAt = DateTime.utc();
    await into.save();
    await into.load("translations");
    return { into, moved: Number(result.rowCount ?? 0) };
}

/** Audits a taxonomy action (`entity_kind: shop_post_category | shop_post_tag`). */
export async function auditTaxonomy(
    ctx: HttpContext,
    kind: "shop_post_category" | "shop_post_tag",
    action: string,
    entityId: number | bigint | null,
    payload: Record<string, unknown>,
): Promise<void> {
    await recordAudit({
        ctx,
        actorUserId: Number(ctx.auth.getUserOrFail().id),
        action,
        entityKind: kind,
        entityId,
        payload,
    });
}
