import type { HttpContext } from "@adonisjs/core/http";

import ShopPost from "#models/shop_post";
import { MAX_SHOP_POSTS } from "#services/posts/post_rules";
import { authorNames, mediaUrls, oldSlugsOf, postCount, relatedOf, taxonomyOf } from "#services/posts/post_service";
import { currentTenantId } from "#services/tenant_context";
import { type AdminRelatedPost, toAdminPost, toAdminPostSummary, toAdminRelatedPost } from "#transformers/posts_transformer";

/**
 * The admin Posts payloads with what the post rows alone do not hold (taxonomy ids, media URLs, the
 * author's name, old slugs, the shop's count), shared by the posts and the draft controllers. The
 * lookups run one after another: they share the request transaction's single connection.
 */

/**
 * Who reads the payload. An AI connection (`viaGrant`) gets no member names: `admin.posts.index` and
 * `admin.posts.store` are declared to MCP as content rows with no personal data.
 */
export interface PostPayloadAudience {
    viaGrant?: boolean;
}

/** The audience of a request: an AI connection when the grant context is set. */
export function postAudience(ctx: HttpContext): PostPayloadAudience {
    return { viaGrant: ctx.mcp !== undefined && ctx.mcp !== null };
}

async function namesFor(ids: Array<number | null>, audience: PostPayloadAudience): Promise<Map<number, string>> {
    return audience.viaGrant ? new Map() : authorNames(ids);
}

/** `AdminPostSummary` rows (needs `loadPostDetail` / the list preloads). */
export async function adminPostSummaries(posts: ShopPost[], audience: PostPayloadAudience = {}) {
    const taxonomy = await taxonomyOf(posts.map((post) => Number(post.id)));
    const covers = await mediaUrls(posts.map((post) => (post.coverMediaId === null ? null : Number(post.coverMediaId))));
    const names = await namesFor(
        posts.map((post) => (post.authorUserId === null ? null : Number(post.authorUserId))),
        audience,
    );
    return posts.map((post) => {
        const entry = taxonomy.get(Number(post.id)) ?? { categoryIds: [], tagIds: [] };
        const cover = post.coverMediaId === null ? null : (covers.get(Number(post.coverMediaId)) ?? null);
        const authorName = post.authorUserId === null ? null : (names.get(Number(post.authorUserId)) ?? null);
        return toAdminPostSummary(post, { ...entry, coverUrl: cover, authorName });
    });
}

/** The manual related posts of a post, in display order (a pick that no longer resolves is left out). */
async function relatedPostsOf(postId: number): Promise<AdminRelatedPost[]> {
    const ids = (await relatedOf([postId])).get(postId) ?? [];
    if (ids.length === 0) return [];
    const rows = await ShopPost.query().where("tenant_id", String(currentTenantId())).whereIn("id", ids).preload("translations");
    const covers = await mediaUrls(rows.map((row) => (row.coverMediaId === null ? null : Number(row.coverMediaId))));
    const byId = new Map(rows.map((row) => [Number(row.id), row]));
    return ids.flatMap((id) => {
        const row = byId.get(id);
        if (!row) return [];
        const cover = row.coverMediaId === null ? null : (covers.get(Number(row.coverMediaId)) ?? null);
        return [toAdminRelatedPost(row, cover)];
    });
}

/** `AdminPost` (needs `loadPostDetail`). */
export async function adminPostDetail(post: ShopPost, audience: PostPayloadAudience = {}) {
    const postId = Number(post.id);
    const coverId = post.coverMediaId === null ? null : Number(post.coverMediaId);
    const ogId = post.ogImageId === null ? null : Number(post.ogImageId);
    const authorId = post.authorUserId === null ? null : Number(post.authorUserId);
    const taxonomy = await taxonomyOf([postId]);
    const urls = await mediaUrls([coverId, ogId]);
    const names = await namesFor([authorId], audience);
    const oldSlugs = await oldSlugsOf(post);
    const used = await postCount();
    const relatedPosts = await relatedPostsOf(postId);
    return toAdminPost(post, {
        ...(taxonomy.get(postId) ?? { categoryIds: [], tagIds: [] }),
        coverUrl: coverId === null ? null : (urls.get(coverId) ?? null),
        ogImageUrl: ogId === null ? null : (urls.get(ogId) ?? null),
        authorName: authorId === null ? null : (names.get(authorId) ?? null),
        oldSlugs,
        relatedPosts,
        used,
        maxPosts: MAX_SHOP_POSTS,
    });
}
