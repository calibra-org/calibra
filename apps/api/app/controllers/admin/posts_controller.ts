import type { HttpContext } from "@adonisjs/core/http";
import { searchTokens } from "@raayti/links";

import ShopPost from "#models/shop_post";
import { assertShopperTextSafe, assertShopperTextsSafe } from "#services/ai/dlp";
import { MAX_SHOP_POSTS } from "#services/posts/post_rules";
import {
    auditPost,
    authorNames,
    checkSlug,
    createPost,
    destroyPost,
    duplicatePost,
    findEditablePost,
    findPost,
    LIVE_VERSION_COLUMNS,
    mediaUrls,
    oldSlugsOf,
    postCount,
    postReferences,
    restorePost,
    taxonomyOf,
    trashPost,
    updatePostMeta,
} from "#services/posts/post_service";
import { tokenClauses } from "#services/search/fold_sql";
import { currentTenantId } from "#services/tenant_context";
import { adminPostsView } from "#table_views/admin/posts";
import { toAdminPost, toAdminPostSummary } from "#transformers/posts_transformer";
import {
    adminPostsListValidator,
    createPostValidator,
    POST_STATUS_TABS,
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

/**
 * Admin Posts (blog spec §3.2): the list with status tabs, counts, slug check, create, the meta
 * form (slug, excerpt, SEO, cover, author, taxonomy, pin) under the §3.2.1 live-affecting gate,
 * duplicate, trash / restore / delete permanently and references. The body and title are written
 * by the draft routes.
 */
export default class AdminPostsController {
    private async summaries(posts: ShopPost[]) {
        const [taxonomy, covers] = await Promise.all([
            taxonomyOf(posts.map((post) => Number(post.id))),
            mediaUrls(posts.map((post) => (post.coverMediaId === null ? null : Number(post.coverMediaId)))),
        ]);
        return posts.map((post) => {
            const entry = taxonomy.get(Number(post.id)) ?? { categoryIds: [], tagIds: [] };
            const cover = post.coverMediaId === null ? null : (covers.get(Number(post.coverMediaId)) ?? null);
            return toAdminPostSummary(post, { ...entry, coverUrl: cover });
        });
    }

    private async detail(post: ShopPost) {
        const postId = Number(post.id);
        const coverId = post.coverMediaId === null ? null : Number(post.coverMediaId);
        const ogId = post.ogImageId === null ? null : Number(post.ogImageId);
        const authorId = post.authorUserId === null ? null : Number(post.authorUserId);
        const [taxonomy, urls, names, oldSlugs, used] = await Promise.all([
            taxonomyOf([postId]),
            mediaUrls([coverId, ogId]),
            authorNames([authorId]),
            oldSlugsOf(post),
            postCount(),
        ]);
        return toAdminPost(post, {
            ...(taxonomy.get(postId) ?? { categoryIds: [], tagIds: [] }),
            coverUrl: coverId === null ? null : (urls.get(coverId) ?? null),
            ogImageUrl: ogId === null ? null : (urls.get(ogId) ?? null),
            authorName: authorId === null ? null : (names.get(authorId) ?? null),
            oldSlugs,
            used,
            maxPosts: MAX_SHOP_POSTS,
        });
    }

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
        return { data: await this.summaries(rows), meta };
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
        return { data: await this.detail(post) };
    }

    /** `GET /api/v1/admin/posts/{id}` — the full record: draft, revision, meta, taxonomy, author, live summary. */
    async show(ctx: HttpContext) {
        return { data: await this.detail(await findPost(ctx, ctx.params.id)) };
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
        }
        return { data: await this.detail(post) };
    }

    /** `POST /api/v1/admin/posts/{id}/duplicate` — the current draft as a new hidden post. */
    async duplicate(ctx: HttpContext) {
        const source = await findPost(ctx, ctx.params.id);
        const actor = actorOf(ctx);
        const post = await duplicatePost(ctx, source, actor);
        await auditPost(ctx, "posts.duplicate", post.id, { from: Number(source.id), slug: post.slug }, actor);
        ctx.response.status(201);
        return { data: await this.detail(post) };
    }

    /** `DELETE /api/v1/admin/posts/{id}` — move to the trash (a live or scheduled post needs `posts.publish`). */
    async destroy(ctx: HttpContext) {
        const post = await findPost(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        if (await trashPost(ctx, post, actor)) await auditPost(ctx, "posts.trash", post.id, { slug: post.slug }, actor);
        return ctx.response.status(204);
    }

    /** `POST /api/v1/admin/posts/{id}/restore` — back to its previous state. */
    async restore(ctx: HttpContext) {
        const post = await findPost(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        if (await restorePost(ctx, post, actor)) await auditPost(ctx, "posts.restore", post.id, { slug: post.slug }, actor);
        return { data: await this.detail(post) };
    }

    /** `DELETE /api/v1/admin/posts/{id}/permanent` — only from the trash, only when nothing links to it. */
    async permanent(ctx: HttpContext) {
        const post = await findPost(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        const id = Number(post.id);
        const slug = post.slug;
        await destroyPost(ctx, post);
        await auditPost(ctx, "posts.delete", id, { slug }, actor);
        return ctx.response.status(204);
    }

    /** `GET /api/v1/admin/posts/{id}/references` — what links to the post ("Linked from"). */
    async references(ctx: HttpContext) {
        const post = await findPost(ctx, ctx.params.id);
        return { data: await postReferences(Number(post.id)) };
    }
}
