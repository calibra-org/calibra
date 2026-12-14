import type { HttpContext } from "@adonisjs/core/http";

import type ShopPostCategory from "#models/shop_post_category";
import { assertShopperTextsSafe } from "#services/ai/dlp";
import { CacheInvalidation } from "#services/cache_invalidation";
import { MAX_CATEGORY_DEPTH, MAX_POST_CATEGORIES } from "#services/posts/post_rules";
import { mediaUrls } from "#services/posts/post_service";
import {
    assertCanDetachTerm,
    auditTaxonomy,
    categoryOldSlugs,
    categoryPostCounts,
    categorySnapshot,
    createCategory,
    deleteCategory,
    findCategory,
    loadCategories,
    lockCategoryTree,
    reorderCategories,
    treeOrder,
    updateCategory,
} from "#services/posts/post_taxonomy_service";
import { withReorderErrors } from "#services/reorder_service";
import { currentTenantId } from "#services/tenant_context";
import { toAdminPostCategory } from "#transformers/posts_transformer";
import {
    createPostCategoryValidator,
    postCategoryReorderValidator,
    updatePostCategoryValidator,
} from "#validators/posts/post_taxonomy_validator";

/**
 * Admin post categories «دسته‌های نوشته‌ها» (blog spec §3.2.2, §5.4): the whole tree (at most
 * {@link MAX_POST_CATEGORIES} nodes, {@link MAX_CATEGORY_DEPTH} levels) with post counts, create,
 * the meta form, delete (children move up, references refuse) and the drag-and-drop reorder.
 */
export default class AdminPostCategoriesController {
    /** The tree in depth-first order, each node presented; `only` narrows the answer to those ids. */
    private async present(only?: readonly number[]) {
        const rows = await loadCategories();
        const ordered = treeOrder(rows);
        const wanted = only ? ordered.filter((node) => only.includes(Number(node.category.id))) : ordered;
        const categories = wanted.map((node) => node.category);
        const counts = await categoryPostCounts();
        const oldSlugs = await categoryOldSlugs(categories);
        const covers = await mediaUrls(categories.map((row) => (row.coverMediaId === null ? null : Number(row.coverMediaId))));
        return {
            data: wanted.map(({ category, depth }) =>
                toAdminPostCategory(category, {
                    depth,
                    postCount: counts.get(Number(category.id)) ?? 0,
                    oldSlugs: oldSlugs.get(Number(category.id)) ?? [],
                    coverUrl: category.coverMediaId === null ? null : (covers.get(Number(category.coverMediaId)) ?? null),
                }),
            ),
            total: rows.length,
        };
    }

    private async one(category: ShopPostCategory) {
        const { data } = await this.present([Number(category.id)]);
        return data[0]!;
    }

    /** `GET /api/v1/admin/post-categories` — every category, depth-first, with limits. */
    async index() {
        const { data, total } = await this.present();
        return { data, meta: { total, max_categories: MAX_POST_CATEGORIES, max_depth: MAX_CATEGORY_DEPTH } };
    }

    /** `POST /api/v1/admin/post-categories` — appended last under its parent. */
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(createPostCategoryValidator);
        await assertShopperTextsSafe(
            [
                { field: "name", value: payload.name },
                { field: "description", value: payload.description },
                { field: "seo", value: payload.seo },
            ],
            ctx.mcp,
        );
        const category = await createCategory(ctx, payload);
        await auditTaxonomy(ctx, "shop_post_category", "post_categories.create", category.id, {
            slug: category.slug,
            parent_id: category.parentId === null ? null : Number(category.parentId),
        });
        await CacheInvalidation.postTaxonomyChanged(currentTenantId());
        ctx.response.status(201);
        return { data: await this.one(category) };
    }

    /** `PATCH /api/v1/admin/post-categories/{id}` — names, slug, description, SEO, cover, noindex; same values = no-op. */
    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(updatePostCategoryValidator);
        const category = await findCategory(ctx, ctx.params.id, { lock: true });
        const previous = categorySnapshot(category);
        await assertShopperTextsSafe(
            [
                { field: "name", value: payload.name, previous: previous.name },
                { field: "description", value: payload.description, previous: previous.description },
                { field: "seo", value: payload.seo, previous: previous.seo },
            ],
            ctx.mcp,
        );
        const { changes, before, after, previousSlug } = await updateCategory(ctx, category, payload);
        if (changes.size > 0) {
            const pick = (snapshot: typeof before) => Object.fromEntries([...changes].map((key) => [key, snapshot[key]]));
            await auditTaxonomy(ctx, "shop_post_category", "post_categories.update", category.id, {
                changes: [...changes],
                before: pick(before),
                after: pick(after),
                ...(previousSlug === null ? {} : { renamed_from: previousSlug }),
            });
            await CacheInvalidation.postTaxonomyChanged(currentTenantId());
        }
        return { data: await this.one(category) };
    }

    /**
     * `DELETE /api/v1/admin/post-categories/{id}` — children move up; 409 while a link points at it;
     * `posts.publish` while a live or scheduled post is in it.
     */
    async destroy(ctx: HttpContext) {
        await lockCategoryTree();
        const category = await findCategory(ctx, ctx.params.id, { lock: true });
        const id = Number(category.id);
        await assertCanDetachTerm(ctx, "category", id);
        const slug = category.slug;
        const { lifted, posts } = await deleteCategory(ctx, category);
        await auditTaxonomy(ctx, "shop_post_category", "post_categories.delete", id, { slug, lifted, posts });
        await CacheInvalidation.postTaxonomyChanged(currentTenantId());
        return ctx.response.status(204);
    }

    /**
     * `POST /api/v1/admin/post-categories/reorder` — one drop: `{ parent_id, ids }` with the parent's
     * full child list in its new order. An unchanged tree writes nothing and records no audit row.
     * Answers the whole tree.
     */
    async reorder(ctx: HttpContext) {
        const { parent_id: parentId, ids } = await ctx.request.validateUsing(postCategoryReorderValidator);
        const { changed } = await withReorderErrors(ctx, () => reorderCategories(ctx, parentId, ids));
        if (changed) {
            await auditTaxonomy(ctx, "shop_post_category", "post_categories.reorder", parentId, { ids });
            await CacheInvalidation.postTaxonomyChanged(currentTenantId());
        }
        const { data, total } = await this.present();
        return { data, meta: { total, max_categories: MAX_POST_CATEGORIES, max_depth: MAX_CATEGORY_DEPTH } };
    }
}
