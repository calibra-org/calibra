import type ShopPost from "#models/shop_post";
import { MAX_SHOP_POSTS } from "#services/posts/post_rules";
import { authorNames, mediaUrls, oldSlugsOf, postCount, taxonomyOf } from "#services/posts/post_service";
import { toAdminPost, toAdminPostSummary } from "#transformers/posts_transformer";

/**
 * The admin Posts payloads with what the post rows alone do not hold (taxonomy ids, media URLs, the
 * author's name, old slugs, the shop's count), shared by the posts and the draft controllers.
 */

/** `AdminPostSummary` rows (needs `loadPostDetail` / the list preloads). */
export async function adminPostSummaries(posts: ShopPost[]) {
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

/** `AdminPost` (needs `loadPostDetail`). */
export async function adminPostDetail(post: ShopPost) {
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
