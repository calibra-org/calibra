import type { HttpContext } from "@adonisjs/core/http";
import { MAX_CATEGORIES_PER_POST, MAX_PINNED_POSTS, MAX_TAGS_PER_POST } from "@raayti/composer/post";

import { can } from "#authz/capabilities";
import { PageFieldException, PageRuleException, StaffRuleException } from "#exceptions/domain_exceptions";

/**
 * The fixed numbers and the error vocabulary of the blog «نوشته‌ها» (blog spec §2.3, §3.2.1, §3.4).
 * Messages live in `resources/lang/{fa,en}/messages.json` under `posts.*`. The exception classes are
 * the Pages ones (rule errors in the `{ errors: [{ code }] }` envelope, field errors in the VineJS
 * shape with `rule` + `field`); the codes are `E_POST*`. The text caps of a post's fields and its
 * taxonomy and the request count caps (`POST_FIELD_MAX`, `POST_TAXONOMY_FIELD_MAX`, `POST_BULK_MAX`,
 * `MAX_CATEGORIES_PER_POST`, `MAX_TAGS_PER_POST`, `MAX_PINNED_POSTS`) are in `@raayti/composer/post`,
 * shared with the admin.
 */

/** Posts per shop, trashed ones included. */
export const MAX_SHOP_POSTS = 2000;

/** Old slugs a post keeps (each redirects to it); renaming past the cap frees the oldest. */
export const POST_SLUG_HISTORY_MAX = 3;

/** Categories per shop. */
export const MAX_POST_CATEGORIES = 200;

/** Depth of the category tree (a root is depth 1). */
export const MAX_CATEGORY_DEPTH = 3;

/** Tags per shop. */
export const MAX_POST_TAGS_PER_SHOP = 1000;

/** How far ahead a publish may be scheduled, in days. */
export const MAX_SCHEDULE_DAYS = 365;

/** The actions `POST /admin/posts/bulk` runs. */
export const POST_BULK_ACTIONS = ["trash", "restore", "delete", "publish", "unpublish", "add_category", "add_tag"] as const;
export type PostBulkAction = (typeof POST_BULK_ACTIONS)[number];

/**
 * The meta a PATCH can change, by wire field name. `focus_keyword` is admin-only data; every other
 * field is what shoppers see of a live post, so changing it on a live or scheduled post needs
 * `posts.publish` (§3.2.1). `pinned` needs it on any post; `trash` is the trash action.
 */
export type PostMetaField =
    | "slug"
    | "excerpt"
    | "seo"
    | "focus_keyword"
    | "noindex"
    | "cover_media_id"
    | "cover_alt"
    | "og_image_id"
    | "author_user_id"
    | "primary_category_id"
    | "category_ids"
    | "tag_ids"
    | "related_post_ids"
    | "pinned"
    | "published_at"
    | "comments_enabled";

/** What {@link assertCanAffectLive} checks: the changed meta fields and the trash action. */
export type PostLiveChange = PostMetaField | "trash";

/** Changes that reach shoppers of a live or scheduled post (§3.2.1). */
export const LIVE_AFFECTING_CHANGES: ReadonlySet<PostLiveChange> = new Set<PostLiveChange>([
    "slug",
    "excerpt",
    "seo",
    "noindex",
    "cover_media_id",
    "cover_alt",
    "og_image_id",
    "author_user_id",
    "primary_category_id",
    "category_ids",
    "tag_ids",
    "related_post_ids",
    "trash",
]);

/** Changes that need `posts.publish` on any post, live or not (pins matter only once live). */
export const ALWAYS_PUBLISH_CHANGES: ReadonlySet<PostLiveChange> = new Set<PostLiveChange>(["pinned", "published_at"]);

/**
 * The changes in `changes` a member of `role` may not make on a post in this state, in the order
 * given (empty when nothing is refused). Pure, so the field × role × state matrix is unit tested.
 */
export function refusedLiveChanges(
    role: string | null | undefined,
    post: { isLiveAffecting: boolean },
    changes: Iterable<PostLiveChange>,
): PostLiveChange[] {
    if (can(role, "posts.publish")) return [];
    const refused: PostLiveChange[] = [];
    for (const change of changes) {
        if (ALWAYS_PUBLISH_CHANGES.has(change) || (post.isLiveAffecting && LIVE_AFFECTING_CHANGES.has(change))) {
            refused.push(change);
        }
    }
    return refused;
}

function message(ctx: HttpContext | null, key: string, fallback: string, data: Record<string, unknown> = {}): string {
    return ctx ? ctx.i18n.t(`messages.posts.${key}`, data, fallback) : fallback;
}

/**
 * 403 `E_FORBIDDEN_CAPABILITY`: a `content.manage` route whose request changes what shoppers see
 * (§3.2.1). A distinct code, not `E_ROLE_REQUIRED`: the admin reloads on that one (the role was
 * lowered), while this only refuses the action.
 */
export function publishCapabilityRequired(ctx: HttpContext | null, fields: readonly string[] = []): StaffRuleException {
    return new StaffRuleException(
        "E_FORBIDDEN_CAPABILITY",
        message(ctx, "capability_publish", "Only a shop admin can change this on a published post."),
        403,
        { capability: "posts.publish", required: "admin", fields },
    );
}

/**
 * Refuses (403 {@link publishCapabilityRequired}) when the caller lacks `posts.publish` and
 * `changes` hold a live-affecting change of a live or scheduled post, or a pin change (§3.2.1).
 */
export function assertCanAffectLive(
    ctx: HttpContext,
    post: { isLiveAffecting: boolean },
    changes: Iterable<PostLiveChange>,
): void {
    const refused = refusedLiveChanges(ctx.auth.getUserOrFail().role, post, changes);
    if (refused.length > 0) throw publishCapabilityRequired(ctx, refused);
}

/**
 * Refuses (403 {@link publishCapabilityRequired}) a caller without `posts.publish`: the per-item
 * check of the bulk `publish` / `unpublish` actions, whose route itself is `content.manage`.
 */
export function assertCanPublish(ctx: HttpContext, fields: readonly string[]): void {
    if (!can(ctx.auth.getUserOrFail().role, "posts.publish")) throw publishCapabilityRequired(ctx, fields);
}

/** 404 `E_POST_NOT_FOUND`. */
export function postNotFound(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException("E_POST_NOT_FOUND", message(ctx, "not_found", "Post not found."), 404);
}

/** 409 `E_POST_TRASHED`: an edit of a post in the trash. */
export function postTrashed(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException("E_POST_TRASHED", message(ctx, "trashed", "This post is in the trash."), 409);
}

/** 409 `E_POST_NEVER_PUBLISHED`: a post can be shown only after its first publish. */
export function postNeverPublished(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_POST_NEVER_PUBLISHED",
        message(ctx, "never_published", "Publish this post before showing it on your store."),
        409,
    );
}

/**
 * 422 `E_POST_PUBLISHED_AT_INVALID` on `published_at`: not an instant, or one in the future (a
 * future time is a schedule, set through publish).
 */
export function publishedAtInvalid(ctx: HttpContext | null, reason: "invalid" | "future"): PageFieldException {
    return reason === "future"
        ? new PageFieldException(
              "E_POST_PUBLISHED_AT_INVALID",
              "published_at",
              message(ctx, "published_at_future", "Set a future time with scheduling."),
          )
        : new PageFieldException(
              "E_POST_PUBLISHED_AT_INVALID",
              "published_at",
              message(ctx, "published_at_invalid", "Pick a valid date and time."),
          );
}

/** 409 `E_POST_NOT_TRASHED`: delete permanently only from the trash. */
export function postNotTrashed(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_POST_NOT_TRASHED",
        message(ctx, "not_trashed", "Move this post to the trash before deleting it."),
        409,
    );
}

/** 409 `E_POST_REFERENCED` with the places that still link to it. */
export function postReferenced(ctx: HttpContext | null, references: unknown[]): PageRuleException {
    return new PageRuleException(
        "E_POST_REFERENCED",
        message(ctx, "referenced", "Other parts of your store still link to this post. Remove those links first."),
        409,
        { references },
    );
}

/** 422 `E_POSTS_LIMIT`. */
export function postsLimit(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_POSTS_LIMIT",
        message(ctx, "limit", "A shop can have at most {max} posts.", { max: MAX_SHOP_POSTS }),
        422,
        { max: MAX_SHOP_POSTS },
    );
}

/** 422 `E_POSTS_PIN_LIMIT`: pinning past {@link MAX_PINNED_POSTS}. */
export function pinLimit(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_POSTS_PIN_LIMIT",
        message(ctx, "pin_limit", "At most {max} posts can be pinned.", { max: MAX_PINNED_POSTS }),
        422,
        { max: MAX_PINNED_POSTS },
    );
}

/** 422 field error on `title.fa`: a post needs a Persian title. */
export function postTitleRequired(ctx: HttpContext | null, field = "title.fa"): PageFieldException {
    return new PageFieldException(
        "E_POST_TITLE_REQUIRED",
        field,
        message(ctx, "title_required", "Give this post a Persian title."),
    );
}

/** 422 field error on a text field (markup, bidi overrides or control characters). */
export function postTextInvalid(ctx: HttpContext | null, code: string, field: string): PageFieldException {
    return new PageFieldException(code, field, message(ctx, "text_invalid", "This text can't be used."));
}

/** 422 field errors on `slug`. */
export function postSlugInvalid(ctx: HttpContext | null, field = "slug"): PageFieldException {
    return new PageFieldException(
        "E_POST_SLUG_INVALID",
        field,
        message(ctx, "slug_invalid", "Use letters, digits and dashes for the address, with at least one letter."),
    );
}

/** 422 field error on `slug`: a word the blog's own addresses use. */
export function postSlugReserved(ctx: HttpContext | null, field = "slug"): PageFieldException {
    return new PageFieldException(
        "E_POST_SLUG_RESERVED",
        field,
        message(ctx, "slug_reserved", "This address is used by the blog itself. Choose another one."),
    );
}

export function postSlugTaken(ctx: HttpContext | null, field = "slug"): PageFieldException {
    return new PageFieldException(
        "E_POST_SLUG_TAKEN",
        field,
        message(ctx, "slug_taken", "Another post uses this address (now or before). Choose another one."),
    );
}

/** 422 on a media field: not an image of this shop. */
export function postMediaNotFound(ctx: HttpContext | null, field: string): PageFieldException {
    return new PageFieldException(
        "E_POST_MEDIA_NOT_FOUND",
        field,
        message(ctx, "media_not_found", "Choose an image from your media library."),
    );
}

/** 422 on `author_user_id`: not a live member of this shop. */
export function authorNotMember(ctx: HttpContext | null): PageFieldException {
    return new PageFieldException(
        "E_POST_AUTHOR_NOT_MEMBER",
        "author_user_id",
        message(ctx, "author_not_member", "Choose an author from your shop's team."),
    );
}

/** 422 on a category field: not a category of this shop. */
export function categoryNotFound(ctx: HttpContext | null, field = "category_ids"): PageFieldException {
    return new PageFieldException(
        "E_POST_CATEGORY_NOT_FOUND",
        field,
        message(ctx, "category_not_found", "Choose a category of this shop's blog."),
    );
}

/** 422 on `tag_ids`: not a tag of this shop. */
export function tagNotFound(ctx: HttpContext | null, field = "tag_ids"): PageFieldException {
    return new PageFieldException(
        "E_POST_TAG_NOT_FOUND",
        field,
        message(ctx, "tag_not_found", "Choose a tag of this shop's blog."),
    );
}

/**
 * 422 on `related_post_ids`: the post itself, or an id that is not a post of this shop (another
 * shop's post is indistinguishable from a missing one).
 */
export function relatedPostInvalid(ctx: HttpContext | null): PageFieldException {
    return new PageFieldException(
        "E_POST_RELATED_INVALID",
        "related_post_ids",
        message(ctx, "related_invalid", "Choose other posts of this shop's blog."),
    );
}

/** 422 on `category_ids`: more than {@link MAX_CATEGORIES_PER_POST}. */
export function tooManyCategories(ctx: HttpContext | null): PageFieldException {
    return new PageFieldException(
        "E_POST_TOO_MANY_CATEGORIES",
        "category_ids",
        message(ctx, "too_many_categories", "A post can be in at most {max} categories.", { max: MAX_CATEGORIES_PER_POST }),
        { max: MAX_CATEGORIES_PER_POST },
    );
}

/** 404 `E_POST_CATEGORY_NOT_FOUND`: the category of the path is not one of this shop's. */
export function postCategoryMissing(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_POST_CATEGORY_NOT_FOUND",
        message(ctx, "category_not_found", "Choose a category of this shop's blog."),
        404,
    );
}

/** 404 `E_POST_TAG_NOT_FOUND`: the tag of the path is not one of this shop's. */
export function postTagMissing(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException("E_POST_TAG_NOT_FOUND", message(ctx, "tag_not_found", "Choose a tag of this shop's blog."), 404);
}

/** 422 `E_POST_CATEGORY_LIMIT`: creating past {@link MAX_POST_CATEGORIES}. */
export function categoryLimit(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_POST_CATEGORY_LIMIT",
        message(ctx, "category_limit", "A shop can have at most {max} post categories.", { max: MAX_POST_CATEGORIES }),
        422,
        { max: MAX_POST_CATEGORIES },
    );
}

/** 422 `E_POST_TAG_LIMIT`: creating past {@link MAX_POST_TAGS_PER_SHOP}. */
export function tagLimit(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_POST_TAG_LIMIT",
        message(ctx, "tag_limit", "A shop can have at most {max} post tags.", { max: MAX_POST_TAGS_PER_SHOP }),
        422,
        { max: MAX_POST_TAGS_PER_SHOP },
    );
}

/** 422 field error: the category would sit deeper than {@link MAX_CATEGORY_DEPTH}. */
export function categoryDepth(ctx: HttpContext | null, field = "parent_id"): PageFieldException {
    return new PageFieldException(
        "E_POST_CATEGORY_DEPTH",
        field,
        message(ctx, "category_depth", "Categories can be at most {max} levels deep.", { max: MAX_CATEGORY_DEPTH }),
        { max: MAX_CATEGORY_DEPTH },
    );
}

/** 422 field error on `ids`: a category moved under itself or one of its subcategories. */
export function categoryCycle(ctx: HttpContext | null): PageFieldException {
    return new PageFieldException(
        "E_POST_CATEGORY_CYCLE",
        "ids",
        message(ctx, "category_cycle", "A category can't go under itself or one of its subcategories."),
    );
}

/** 409 `E_POST_CATEGORY_REFERENCED` with the places that still link to the category. */
export function categoryReferenced(ctx: HttpContext | null, references: unknown[]): PageRuleException {
    return new PageRuleException(
        "E_POST_CATEGORY_REFERENCED",
        message(ctx, "category_referenced", "Other parts of your store still link to this category. Remove those links first."),
        409,
        { references },
    );
}

/** 422 field error on `slug`: a category or tag slug that breaks the slug shape. */
export function taxonomySlugInvalid(ctx: HttpContext | null, kind: "category" | "tag"): PageFieldException {
    return new PageFieldException(
        kind === "category" ? "E_POST_CATEGORY_SLUG_INVALID" : "E_POST_TAG_SLUG_INVALID",
        "slug",
        message(ctx, "slug_invalid", "Use letters, digits and dashes for the address, with at least one letter."),
    );
}

/** 422 field error on `slug`: another category (now or before) or another tag uses it. */
export function taxonomySlugTaken(ctx: HttpContext | null, kind: "category" | "tag"): PageFieldException {
    return kind === "category"
        ? new PageFieldException(
              "E_POST_CATEGORY_SLUG_TAKEN",
              "slug",
              message(ctx, "category_slug_taken", "Another category uses this address (now or before). Choose another one."),
          )
        : new PageFieldException(
              "E_POST_TAG_SLUG_TAKEN",
              "slug",
              message(ctx, "tag_slug_taken", "Another tag uses this address. Choose another one."),
          );
}

/** 422 field error on `name.fa`: another tag has the same name (spelling variants folded). */
export function tagNameTaken(ctx: HttpContext | null, existingId: number): PageFieldException {
    return new PageFieldException(
        "E_POST_TAG_NAME_TAKEN",
        "name.fa",
        message(ctx, "tag_name_taken", "Another tag has this name. Merge the two tags instead."),
        { tag_id: existingId },
    );
}

/** 422 field error on `into_id`: a tag cannot be merged into itself. */
export function tagMergeSelf(ctx: HttpContext | null): PageFieldException {
    return new PageFieldException(
        "E_POST_TAG_MERGE_SELF",
        "into_id",
        message(ctx, "tag_merge_self", "Choose another tag to merge this one into."),
    );
}

/** How long a preview link stays valid, in seconds (blog spec §3.8). */
export const POST_PREVIEW_TTL_SECONDS = 30 * 60;

/** 409 `E_POST_STALE`: the draft moved on since `base_revision`; carries the current revision and its writer. */
export function postStale(
    ctx: HttpContext | null,
    current: { revision: number; updatedBy: number | null; updatedByName: string | null },
): PageRuleException {
    return new PageRuleException(
        "E_POST_STALE",
        message(ctx, "stale", "This post was changed somewhere else. Reload the page."),
        409,
        { revision: current.revision, updated_by: current.updatedBy, updated_by_name: current.updatedByName },
    );
}

/** 413 `E_POST_TOO_LARGE`: the body is over the byte cap. */
export function postTooLarge(ctx: HttpContext | null, max: number): PageRuleException {
    return new PageRuleException(
        "E_POST_TOO_LARGE",
        message(ctx, "too_large", "This post is too large. Shorten part of it."),
        413,
        { max },
    );
}

/** One problem with a submitted body: a `@raayti/composer/post` issue or a tenant check (`E_POST_*_NOT_FOUND`). */
export interface PostDocumentIssue {
    code: string;
    path: string;
    params?: Record<string, string | number>;
}

/** 422 `E_POST_INVALID` with the issues (at most 50), each carrying its JSON path. */
export function postInvalid(ctx: HttpContext | null, issues: readonly PostDocumentIssue[]): PageRuleException {
    return new PageRuleException("E_POST_INVALID", message(ctx, "invalid", "This post's content isn't valid."), 422, {
        issues: issues.slice(0, 50),
    });
}

/** 422 `E_POST_NOT_PUBLISHABLE` with the issues (an empty body: `E_POST_BODY_REQUIRED`). */
export function postNotPublishable(ctx: HttpContext | null, issues: readonly PostDocumentIssue[]): PageRuleException {
    const body = issues.some((issue) => issue.code === "E_POST_BODY_REQUIRED");
    return new PageRuleException(
        "E_POST_NOT_PUBLISHABLE",
        body
            ? message(ctx, "body_required", "Write the post's text before publishing it.")
            : message(ctx, "not_publishable", "This post isn't ready to publish yet."),
        422,
        { issues },
    );
}

/** 422 `E_POST_SCHEDULE_INVALID`: not a future instant with an offset, or past {@link MAX_SCHEDULE_DAYS}. */
export function postScheduleInvalid(ctx: HttpContext | null, tooFar = false): PageRuleException {
    return new PageRuleException(
        "E_POST_SCHEDULE_INVALID",
        tooFar
            ? message(ctx, "schedule_too_far", "Choose a time within the next year.")
            : message(ctx, "schedule_invalid", "Choose a time in the future."),
        422,
        { max_days: MAX_SCHEDULE_DAYS },
    );
}

/** 404 `E_POST_VERSION_NOT_FOUND`: no such version of this post. */
export function postVersionNotFound(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_POST_VERSION_NOT_FOUND",
        message(ctx, "version_not_found", "This version of the post wasn't found."),
        404,
    );
}

/** 422 `E_POST_TOO_MANY_TAGS`: more than {@link MAX_TAGS_PER_POST}. */
export function tooManyTags(ctx: HttpContext | null): PageFieldException {
    return new PageFieldException(
        "E_POST_TOO_MANY_TAGS",
        "tag_ids",
        message(ctx, "too_many_tags", "A post can have at most {max} tags.", { max: MAX_TAGS_PER_POST }),
        { max: MAX_TAGS_PER_POST },
    );
}

/** 422 field error on a bulk action that needs a target (`category_id` / `tag_id`). */
export function bulkTargetRequired(ctx: HttpContext | null, field: "category_id" | "tag_id"): PageFieldException {
    return field === "category_id" ? categoryNotFound(ctx, field) : tagNotFound(ctx, field);
}
