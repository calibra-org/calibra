import { type BlockDiff, postSlugPath, publishWarnings, readiness } from "@raayti/composer/post";

import type ShopPost from "#models/shop_post";
import type ShopPostCategory from "#models/shop_post_category";
import type ShopPostTag from "#models/shop_post_tag";
import type ShopPostVersion from "#models/shop_post_version";
import { liveVersionOf, titleOf, translationOf } from "#services/posts/post_service";
import { categoryPath, categorySnapshot, tagPath, tagSnapshot } from "#services/posts/post_taxonomy_service";

/**
 * Response shapes of the admin Posts routes (`AdminPostSummary`, `AdminPost`). Picked field by
 * field: the draft hash, the scheduled document and actor ids other than the author never leave
 * through these. Both name the author for the dashboard; an AI connection gets `author_name: null`
 * and an empty `author.name` (`postAudience`), so `posts_list` and `post_create` stay free of
 * personal data.
 */

const iso = (value: { toISO(): string | null } | null | undefined) => (value ? value.toISO()! : null);
const id = (value: bigint | number | null | undefined) => (value === null || value === undefined ? null : Number(value));

/** What the list row needs beyond the post row. */
export interface PostSummaryExtra {
    categoryIds: number[];
    tagIds: number[];
    coverUrl: string | null;
    /** The author's display name (the email's local part when the member has no name); `null` for an AI connection. */
    authorName: string | null;
}

/**
 * How ready the post's DRAFT is to publish: the six checks the editor's meter counts
 * (`@raayti/composer/post` `readiness`), read in Persian, the shop's main language. `missing` keeps
 * the meter's order.
 */
function postReadiness(post: ShopPost, categoryIds: readonly number[]) {
    const fa = translationOf(post, "fa");
    const result = readiness(
        publishWarnings({
            document: post.draft,
            coverMediaId: id(post.coverMediaId),
            excerpt: fa?.excerpt ?? "",
            categoryIds,
            seoDescription: fa?.seoDescription ?? "",
        }),
    );
    return {
        passed: result.passed,
        total: result.total,
        missing: result.checks.filter((check) => check.warning !== null).map((check) => check.code),
    };
}

/** `AdminPostSummary`. Needs `translations` and `publishedVersion` loaded (`loadPostDetail`). */
export function toAdminPostSummary(post: ShopPost, extra: PostSummaryExtra) {
    const live = liveVersionOf(post);
    return {
        id: Number(post.id),
        slug: post.slug,
        url_path: postSlugPath(post.slug),
        title: titleOf(post),
        visible: post.visible,
        display_status: post.displayStatus,
        has_unpublished_changes: post.hasUnpublishedChanges,
        noindex: post.noindex,
        pinned: post.pinned,
        pin_position: post.pinPosition,
        /** A post created in this request has no column defaults loaded yet. */
        comments_enabled: post.commentsEnabled ?? true,
        comments_count: Number(post.commentsCount ?? 0),
        author_user_id: id(post.authorUserId),
        author_name: post.authorUserId === null ? null : extra.authorName,
        primary_category_id: id(post.primaryCategoryId),
        category_ids: extra.categoryIds,
        tag_ids: extra.tagIds,
        cover_media_id: id(post.coverMediaId),
        cover_url: extra.coverUrl,
        reading_minutes: live ? live.readingMinutes : null,
        readiness: postReadiness(post, extra.categoryIds),
        published_at: iso(post.publishedAt),
        content_updated_at: iso(post.contentUpdatedAt),
        scheduled_publish_at: iso(post.scheduledPublishAt),
        draft_saved_at: iso(post.draftSavedAt),
        updated_at: iso(post.updatedAt)!,
        deleted_at: iso(post.deletedAt),
    };
}

/** `AdminRelatedPost`: a manual related pick as the editor lists it. Needs `translations` loaded. */
export function toAdminRelatedPost(post: ShopPost, coverUrl: string | null) {
    return {
        id: Number(post.id),
        title: titleOf(post),
        slug: post.slug,
        cover_url: coverUrl,
        display_status: post.displayStatus,
    };
}

export type AdminRelatedPost = ReturnType<typeof toAdminRelatedPost>;

function localeTexts(post: ShopPost, pick: (row: NonNullable<ReturnType<typeof translationOf>>) => string | null) {
    const fa = translationOf(post, "fa");
    const en = translationOf(post, "en");
    return { fa: fa ? pick(fa) : null, en: en ? pick(en) : null };
}

/**
 * `AdminPost`: the summary plus the draft, meta, author, old slugs, the manual related posts, live
 * summary and the shop's limits.
 */
export function toAdminPost(
    post: ShopPost,
    extra: PostSummaryExtra & {
        ogImageUrl: string | null;
        oldSlugs: string[];
        relatedPosts: AdminRelatedPost[];
        used: number;
        maxPosts: number;
    },
) {
    const live = liveVersionOf(post);
    const seo = (locale: "fa" | "en") => {
        const row = translationOf(post, locale);
        return row
            ? { title: row.seoTitle ?? null, description: row.seoDescription ?? null }
            : { title: null, description: null };
    };
    return {
        ...toAdminPostSummary(post, extra),
        document: post.draft,
        revision: post.draftRevision,
        excerpt: localeTexts(post, (row) => row.excerpt ?? null),
        seo: { fa: seo("fa"), en: seo("en") },
        focus_keyword: localeTexts(post, (row) => row.focusKeyword ?? null),
        cover_alt: localeTexts(post, (row) => row.coverAlt ?? null),
        og_image_id: id(post.ogImageId),
        og_image_url: extra.ogImageUrl,
        author: post.authorUserId === null ? null : { id: Number(post.authorUserId), name: extra.authorName ?? "" },
        old_slugs: extra.oldSlugs,
        related_posts: extra.relatedPosts,
        live: live
            ? {
                  version_id: Number(live.id),
                  number: live.number,
                  title: live.titleEn ? { fa: live.titleFa ?? "", en: live.titleEn } : { fa: live.titleFa ?? "" },
                  published_at: iso(live.createdAt)!,
                  reading_minutes: live.readingMinutes,
                  word_count: live.wordCount,
              }
            : null,
        limits: { max_posts: extra.maxPosts, used: extra.used },
    };
}

/** `{ fa, en? }` with `en` only when it has text (the post title shape). */
function nameOf(name: { fa: string; en: string | null }): { fa: string; en?: string } {
    return name.en ? { fa: name.fa, en: name.en } : { fa: name.fa };
}

/** `AdminPostCategory`: one node of the tree. Needs `translations` loaded. */
export function toAdminPostCategory(
    category: ShopPostCategory,
    extra: { depth: number; postCount: number; oldSlugs: string[]; coverUrl: string | null },
) {
    const snapshot = categorySnapshot(category);
    return {
        id: Number(category.id),
        parent_id: id(category.parentId),
        position: category.position,
        depth: extra.depth,
        slug: category.slug,
        url_path: categoryPath(category.slug),
        old_slugs: extra.oldSlugs,
        name: nameOf(snapshot.name),
        description: snapshot.description,
        seo: snapshot.seo,
        cover_media_id: snapshot.cover_media_id,
        cover_url: extra.coverUrl,
        noindex: category.noindex,
        post_count: extra.postCount,
        created_at: iso(category.createdAt)!,
        updated_at: iso(category.updatedAt)!,
    };
}

/** `AdminPostTag`. Needs `translations` loaded. */
export function toAdminPostTag(tag: ShopPostTag, extra: { postCount: number }) {
    const snapshot = tagSnapshot(tag);
    return {
        id: Number(tag.id),
        slug: tag.slug,
        url_path: tagPath(tag.slug),
        name: nameOf(snapshot.name),
        post_count: extra.postCount,
        created_at: iso(tag.createdAt)!,
        updated_at: iso(tag.updatedAt)!,
    };
}

/** `AdminPostVersionSummary`: one row of the versions list (no document). */
export function toAdminPostVersionSummary(version: ShopPostVersion, publishers: Map<number, string>, currentId: number | null) {
    const publisher = version.publishedBy === null ? null : Number(version.publishedBy);
    return {
        id: Number(version.id),
        post_id: Number(version.postId),
        number: version.number,
        source: version.source as "publish" | "restore" | "schedule",
        restored_from_id: id(version.restoredFromId),
        note: version.note,
        title: version.titleEn ? { fa: version.titleFa ?? "", en: version.titleEn } : { fa: version.titleFa ?? "" },
        published_by: publisher === null ? null : { id: publisher, name: publishers.get(publisher) ?? "" },
        published_at: iso(version.createdAt)!,
        reading_minutes: version.readingMinutes,
        word_count: version.wordCount,
        is_current: currentId !== null && Number(version.id) === currentId,
    };
}

/** `AdminPostVersion`: the summary plus the body and its block diff against `compare`. */
export function toAdminPostVersion(
    version: ShopPostVersion,
    publishers: Map<number, string>,
    currentId: number | null,
    compare: { against: "draft" | "live" | number; diff: BlockDiff[] },
) {
    return {
        ...toAdminPostVersionSummary(version, publishers, currentId),
        document: version.document,
        author_name: version.authorName,
        has_en: version.hasEn,
        excerpt_auto: { fa: version.excerptAutoFa, en: version.excerptAutoEn },
        product_ids: version.productIds ?? [],
        compare: { against: compare.against, diff: compare.diff },
    };
}
