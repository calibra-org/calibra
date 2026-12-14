import type { HttpContext } from "@adonisjs/core/http";
import { searchTokens } from "@raayti/links";

import ShopPost from "#models/shop_post";
import { assertShopperTextSafe, assertShopperTextsSafe } from "#services/ai/dlp";
import { CacheInvalidation } from "#services/cache_invalidation";
import { runPostBulk, type PostBulkTarget } from "#services/posts/post_bulk";
import { adminPostDetail, adminPostSummaries, postAudience } from "#services/posts/post_payloads";
import { bulkTargetRequired, type PostMetaField } from "#services/posts/post_rules";
import {
    auditPost,
    checkSlug,
    createPost,
    destroyPost,
    duplicatePost,
    findEditablePost,
    findPost,
    loadPostDetail,
    LIVE_VERSION_COLUMNS,
    postReferences,
    restorePost,
    taxonomyRowExists,
    trashPost,
    updatePostMeta,
} from "#services/posts/post_service";
import { reorderSiblings, withReorderErrors } from "#services/reorder_service";
import { tokenClauses } from "#services/search/fold_sql";
import { currentTenantId } from "#services/tenant_context";
import { adminPostsView } from "#table_views/admin/posts";
import {
    adminPostsListValidator,
    createPostValidator,
    POST_STATUS_TABS,
    postBulkValidator,
    postPinsReorderValidator,
    type PostStatusTab,
    postSlugCheckValidator,
    updatePostValidator,
} from "#validators/posts/post_validator";

type PostQuery = ReturnType<typeof ShopPost.query>;

/**
 * Narrows a post query to one status tab. The tabs partition by display status (trashed →
 * scheduled → draft → hidden → published) except `pinned` (any pinned post) and `all` (not trashed).
 */
function applyStatus(query: PostQuery, status: PostStatusTab): void {
    if (status === "trash") {
        query.whereNotNull("deleted_at");
        return;
    }
    query.whereNull("deleted_at");
    if (status === "pinned") query.where("pinned", true);
    else if (status === "scheduled") query.whereNotNull("scheduled_publish_at");
    else if (status === "draft") query.whereNull("scheduled_publish_at").whereNull("published_version_id");
    else if (status === "hidden")
        query.whereNull("scheduled_publish_at").whereNotNull("published_version_id").where("visible", false);
    else if (status === "published")
        query.whereNull("scheduled_publish_at").whereNotNull("published_version_id").where("visible", true);
}

function actorOf(ctx: HttpContext): number {
    return Number(ctx.auth.getUserOrFail().id);
}

const tenant = () => String(currentTenantId());

/** Meta fields that change how links to a post resolve (its URL). */
const LINK_FIELDS: readonly PostMetaField[] = ["slug"];

/** Meta fields that move a post between archives. */
const TAXONOMY_FIELDS: readonly PostMetaField[] = ["category_ids", "tag_ids", "primary_category_id"];

/**
 * Admin Posts (blog spec §3.2): the list with status tabs, counts, slug check, create, the meta
 * form (slug, excerpt, SEO, cover, author, taxonomy, pin) under the §3.2.1 live-affecting gate,
 * duplicate, trash / restore / delete permanently and references. The body and title are written
 * by the draft routes.
 */
export default class AdminPostsController {
    /**
     * `GET /api/v1/admin/posts` — TableView list; `status` tab, `q` (draft titles + slug, folded,
     * every word must match), `category_id`, `tag_id`, `author_id`. The pinned tab follows the pin
     * order unless a sort is given.
     */
    async index(ctx: HttpContext) {
        const qs = ctx.request.qs();
        const parsed = await adminPostsListValidator.validate(qs);
        const query = ShopPost.query()
            .where("tenant_id", tenant())
            .preload("translations")
            .preload("publishedVersion", (version) => version.select(...LIVE_VERSION_COLUMNS));
        const status = (parsed.status ?? "all") as PostStatusTab;
        applyStatus(query, status);
        const tokens = parsed.q ? searchTokens(parsed.q) : [];
        if (tokens.length > 0) {
            const match = tokenClauses("t.title || ' ' || shop_posts.slug", tokens);
            query.whereExists((sub) =>
                sub
                    .from("shop_post_translations as t")
                    .whereColumn("t.post_id", "shop_posts.id")
                    .whereRaw(match.sql, match.bindings),
            );
        }
        if (parsed.category_id !== undefined) {
            query.whereExists((sub) =>
                sub
                    .from("shop_post_category_links as c")
                    .whereColumn("c.post_id", "shop_posts.id")
                    .where("c.category_id", parsed.category_id!),
            );
        }
        if (parsed.tag_id !== undefined) {
            query.whereExists((sub) =>
                sub.from("shop_post_tag_links as g").whereColumn("g.post_id", "shop_posts.id").where("g.tag_id", parsed.tag_id!),
            );
        }
        if (parsed.author_id !== undefined) query.where("author_user_id", parsed.author_id);
        /** The validator fills the default sort in, so "no sort given" is read off the raw query. */
        const sortGiven = [qs.sort, qs["sort[]"]].some(
            (value) => value !== undefined && value !== "" && !(Array.isArray(value) && value.length === 0),
        );
        const pinOrder = status === "pinned" && !sortGiven;
        const { data: rows, meta } = await adminPostsView.run<ShopPost>(
            query,
            parsed,
            pinOrder ? { sort: { pin_position: { dir: "asc" } } } : undefined,
        );
        return { data: await adminPostSummaries(rows, postAudience(ctx)), meta };
    }

    /** `GET /api/v1/admin/posts/counts` — the status tab buckets. */
    async counts() {
        const out = Object.fromEntries(POST_STATUS_TABS.map((tab) => [tab, 0])) as Record<PostStatusTab, number>;
        for (const status of POST_STATUS_TABS) {
            const query = ShopPost.query().where("tenant_id", tenant());
            applyStatus(query, status);
            const row = await query.count("* as total").first();
            out[status] = Number(row?.$extras.total ?? 0);
        }
        return { data: out };
    }

    /** `GET /api/v1/admin/posts/slug-check?slug=&post_id=` — normalized slug + availability. */
    async slugCheck(ctx: HttpContext) {
        const { slug, post_id: postId } = await postSlugCheckValidator.validate(ctx.request.qs());
        return { data: await checkSlug(slug, postId ?? null) };
    }

    /** `POST /api/v1/admin/posts` — a hidden, never-published post with an empty body. */
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(createPostValidator);
        await assertShopperTextSafe("title", payload.title, undefined, ctx.mcp);
        const actor = actorOf(ctx);
        const post = await createPost(ctx, payload, actor);
        await auditPost(ctx, "posts.create", post.id, { slug: post.slug }, actor);
        ctx.response.status(201);
        return { data: await adminPostDetail(post, postAudience(ctx)) };
    }

    /**
     * `POST /api/v1/admin/posts/bulk` — `{ action, ids, category_id?, tag_id? }`. Each post runs
     * under its single-post rules; refusals are reported per post (`ok: false` + the code), never
     * all-or-nothing. `add_category` / `add_tag` need a category / tag of this shop (422 otherwise).
     */
    async bulk(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(postBulkValidator);
        const target: PostBulkTarget = {};
        if (payload.action === "add_category") {
            if (payload.category_id === undefined || !(await taxonomyRowExists("category", payload.category_id)))
                throw bulkTargetRequired(ctx, "category_id");
            target.categoryId = payload.category_id;
        }
        if (payload.action === "add_tag") {
            if (payload.tag_id === undefined || !(await taxonomyRowExists("tag", payload.tag_id)))
                throw bulkTargetRequired(ctx, "tag_id");
            target.tagId = payload.tag_id;
        }
        const { items, changedIds } = await runPostBulk(ctx, payload.action, payload.ids, actorOf(ctx), target);
        if (changedIds.length > 0) {
            await CacheInvalidation.postsChanged(currentTenantId(), changedIds, {
                linkAffecting: payload.action !== "add_category" && payload.action !== "add_tag",
                taxonomyAffecting: true,
            });
        }
        const succeeded = items.filter((item) => item.ok).length;
        return { data: { action: payload.action, results: items, succeeded, failed: items.length - succeeded } };
    }

    /**
     * `POST /api/v1/admin/posts/pins/reorder` — `{ ids }`: every pinned post once, in the new order
     * (drag-and-drop in the pinned tab). `posts.publish` only (the route gate). The same order is a
     * no-op (no write, no audit). Answers the pinned posts in order.
     */
    async reorderPins(ctx: HttpContext) {
        const { ids } = await ctx.request.validateUsing(postPinsReorderValidator);
        const { changed, rows } = await withReorderErrors(ctx, () =>
            reorderSiblings({
                model: ShopPost,
                attribute: "pinPosition",
                ids,
                scope: (query) => query.where("pinned", true).whereNull("deleted_at"),
            }),
        );
        const actor = actorOf(ctx);
        if (changed) {
            await auditPost(ctx, "posts.pin_reorder", null, { ids }, actor);
            await CacheInvalidation.postsChanged(currentTenantId(), []);
        }
        for (const row of rows) await loadPostDetail(row);
        return { data: await adminPostSummaries(rows) };
    }

    /** `GET /api/v1/admin/posts/{id}` — the full record: draft, revision, meta, taxonomy, author, live summary. */
    async show(ctx: HttpContext) {
        return { data: await adminPostDetail(await findPost(ctx, ctx.params.id)) };
    }

    /**
     * `PATCH /api/v1/admin/posts/{id}` — meta only (§3.2.1 gates). Repeating the stored values is a
     * no-op: 200, no audit.
     */
    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(updatePostValidator);
        const post = await findEditablePost(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        const result = await updatePostMeta(ctx, post, payload, actor);
        const { changes, previousSlug, before, after } = result;
        if (changes.size > 0) {
            await assertShopperTextsSafe(
                [
                    { field: "excerpt", value: after.excerpt, previous: before.excerpt },
                    { field: "seo", value: after.seo, previous: before.seo },
                    { field: "cover_alt", value: after.cover_alt, previous: before.cover_alt },
                ],
                ctx.mcp,
            );
            if (previousSlug !== null)
                await auditPost(ctx, "posts.rename", post.id, { from: previousSlug, to: post.slug }, actor);
            const pick = (snapshot: typeof before) =>
                Object.fromEntries([...changes].map((change) => [change, snapshot[change]]));
            await auditPost(
                ctx,
                "posts.update",
                post.id,
                { changes: [...changes], before: pick(before), after: pick(after) },
                actor,
            );
            await CacheInvalidation.postsChanged(currentTenantId(), [Number(post.id)], {
                linkAffecting: LINK_FIELDS.some((field) => changes.has(field)),
                taxonomyAffecting: TAXONOMY_FIELDS.some((field) => changes.has(field)),
            });
        }
        return { data: await adminPostDetail(post) };
    }

    /** `POST /api/v1/admin/posts/{id}/duplicate` — the current draft as a new hidden post. */
    async duplicate(ctx: HttpContext) {
        const source = await findPost(ctx, ctx.params.id);
        const actor = actorOf(ctx);
        const post = await duplicatePost(ctx, source, actor);
        await auditPost(ctx, "posts.duplicate", post.id, { from: Number(source.id), slug: post.slug }, actor);
        ctx.response.status(201);
        return { data: await adminPostDetail(post) };
    }

    /** `DELETE /api/v1/admin/posts/{id}` — move to the trash (a live or scheduled post needs `posts.publish`). */
    async destroy(ctx: HttpContext) {
        const post = await findPost(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        if (await trashPost(ctx, post, actor)) {
            await auditPost(ctx, "posts.trash", post.id, { slug: post.slug }, actor);
            await CacheInvalidation.postsChanged(currentTenantId(), [Number(post.id)], {
                linkAffecting: true,
                taxonomyAffecting: true,
            });
        }
        return ctx.response.status(204);
    }

    /** `POST /api/v1/admin/posts/{id}/restore` — back to its previous state. */
    async restore(ctx: HttpContext) {
        const post = await findPost(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        if (await restorePost(ctx, post, actor)) {
            await auditPost(ctx, "posts.restore", post.id, { slug: post.slug }, actor);
            await CacheInvalidation.postsChanged(currentTenantId(), [Number(post.id)], {
                linkAffecting: true,
                taxonomyAffecting: true,
            });
        }
        return { data: await adminPostDetail(post) };
    }

    /** `DELETE /api/v1/admin/posts/{id}/permanent` — only from the trash, only when nothing links to it. */
    async permanent(ctx: HttpContext) {
        const post = await findPost(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        const id = Number(post.id);
        const slug = post.slug;
        await destroyPost(ctx, post);
        await auditPost(ctx, "posts.delete", id, { slug }, actor);
        await CacheInvalidation.postsChanged(currentTenantId(), [id], { linkAffecting: true, taxonomyAffecting: true });
        return ctx.response.status(204);
    }

    /** `GET /api/v1/admin/posts/{id}/references` — what links to the post ("Linked from"). */
    async references(ctx: HttpContext) {
        const post = await findPost(ctx, ctx.params.id);
        return { data: await postReferences(Number(post.id)) };
    }
}
