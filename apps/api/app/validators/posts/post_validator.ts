import {
    MAX_CATEGORIES_PER_POST,
    MAX_PINNED_POSTS,
    MAX_RELATED_POSTS,
    MAX_TAGS_PER_POST,
    POST_BULK_MAX,
    POST_FIELD_MAX,
    POST_SLUG_INPUT_MAX,
} from "@raayti/composer/post";
import vine from "@vinejs/vine";

import { POST_BULK_ACTIONS } from "#services/posts/post_rules";
import { adminPostVersionsView } from "#table_views/admin/post_versions";
import { adminPostsView } from "#table_views/admin/posts";

/**
 * Request shapes of the admin Posts routes (blog spec §3.3). Text rules beyond lengths (no markup,
 * no bidi overrides) and the slug rules run in the service, so they answer with the field-level
 * `E_POST_*` codes. The title is not here past create: it is draft content (D6).
 */

/** The status tabs of the list. */
export const POST_STATUS_TABS = ["all", "published", "scheduled", "draft", "hidden", "pinned", "trash"] as const;
export type PostStatusTab = (typeof POST_STATUS_TABS)[number];

const id = () => vine.number().withoutDecimals().min(1);

/** `GET /admin/posts`: TableView grammar plus the tab, the search and the taxonomy / author filters. */
export const adminPostsListValidator = adminPostsView.compileStrict({
    extras: {
        q: vine.string().trim().maxLength(120).optional(),
        status: vine.enum(POST_STATUS_TABS).optional(),
        category_id: id().optional(),
        tag_id: id().optional(),
        author_id: id().optional(),
    },
});

const categoryIds = vine.array(id()).maxLength(MAX_CATEGORIES_PER_POST).distinct();
const tagIds = vine.array(id()).maxLength(MAX_TAGS_PER_POST).distinct();
const relatedPostIds = vine.array(id()).maxLength(MAX_RELATED_POSTS).distinct();

/** `POST /admin/posts` (`AdminPostCreate`). */
export const createPostValidator = vine.compile(
    vine.object({
        title: vine.object({ fa: vine.string().trim().minLength(1).maxLength(POST_FIELD_MAX.title) }),
        slug: vine.string().trim().maxLength(POST_SLUG_INPUT_MAX).optional().nullable(),
        category_ids: categoryIds.clone().optional(),
        tag_ids: tagIds.clone().optional(),
    }),
);

const localeText = (max: number) =>
    vine
        .object({
            fa: vine.string().trim().maxLength(max).optional().nullable(),
            en: vine.string().trim().maxLength(max).optional().nullable(),
        })
        .optional();

const seoLocale = vine
    .object({
        title: vine.string().trim().maxLength(POST_FIELD_MAX.seoTitle).optional().nullable(),
        description: vine.string().trim().maxLength(POST_FIELD_MAX.seoDescription).optional().nullable(),
    })
    .optional();

/** `PATCH /admin/posts/{id}` (`AdminPostUpdate`): meta only, every field optional, no title. */
export const updatePostValidator = vine.compile(
    vine.object({
        slug: vine.string().trim().minLength(1).maxLength(POST_SLUG_INPUT_MAX).optional(),
        excerpt: localeText(POST_FIELD_MAX.excerpt),
        seo: vine.object({ fa: seoLocale, en: seoLocale }).optional(),
        focus_keyword: localeText(POST_FIELD_MAX.focusKeyword),
        cover_alt: localeText(POST_FIELD_MAX.coverAlt),
        noindex: vine.boolean().optional(),
        cover_media_id: id().optional().nullable(),
        og_image_id: id().optional().nullable(),
        author_user_id: id().optional().nullable(),
        primary_category_id: id().optional().nullable(),
        category_ids: categoryIds.clone().optional(),
        tag_ids: tagIds.clone().optional(),
        /** Manual related posts, in display order (same shop, never the post itself; checked in the service). */
        related_post_ids: relatedPostIds.clone().optional(),
        pinned: vine.boolean().optional(),
        /** Whether shoppers may comment on the post (a closed post keeps its approved comments readable). */
        comments_enabled: vine.boolean().optional(),
        /** The first-publish date of a published post: an ISO instant, now or earlier (checked in the service). */
        published_at: vine.string().trim().maxLength(40).optional(),
    }),
);

/** `GET /admin/posts/slug-check`. */
export const postSlugCheckValidator = vine.compile(
    vine.object({
        slug: vine.string().maxLength(POST_SLUG_INPUT_MAX),
        post_id: id().optional(),
    }),
);

const revision = vine.number().withoutDecimals().min(1);

/**
 * `PUT /admin/posts/{id}/draft` (`AdminPostDraftWrite`): the whole body plus, optionally, the draft
 * titles (the only title writer, D6). The body's rules live in `@raayti/composer/post`; the titles'
 * text rules in the service. Read from the untrimmed body (rich text keeps its edge spaces).
 */
export const postDraftValidator = vine.compile(
    vine.object({
        base_revision: revision,
        document: vine.any(),
        title: vine
            .object({
                fa: vine
                    .string()
                    .maxLength(POST_FIELD_MAX.title + 40)
                    .optional()
                    .nullable(),
                en: vine
                    .string()
                    .maxLength(POST_FIELD_MAX.title + 40)
                    .optional()
                    .nullable(),
            })
            .optional(),
    }),
);

/** `POST /admin/posts/{id}/draft/discard`, `…/versions/{versionId}/restore`. */
export const postBaseRevisionValidator = vine.compile(vine.object({ base_revision: revision }));

/** `POST /admin/posts/{id}/publish` (`AdminPostPublish`); `publish_at` is read in the service. */
export const postPublishValidator = vine.compile(
    vine.object({
        base_revision: revision,
        note: vine.string().trim().maxLength(POST_FIELD_MAX.versionNote).optional().nullable(),
        publish_at: vine.string().trim().maxLength(40).optional().nullable(),
    }),
);

/** `POST /admin/posts/{id}/visibility`. */
export const postVisibilityValidator = vine.compile(vine.object({ visible: vine.boolean() }));

/** `POST /admin/posts/bulk` (`AdminPostBulk`); `category_id` / `tag_id` are checked per action. */
export const postBulkValidator = vine.compile(
    vine.object({
        action: vine.enum(POST_BULK_ACTIONS),
        ids: vine.array(id()).minLength(1).maxLength(POST_BULK_MAX).distinct(),
        category_id: id().optional(),
        tag_id: id().optional(),
    }),
);

/** `POST /admin/posts/pins/reorder` (`AdminPostPinsReorder`): every pinned post, in the new order. */
export const postPinsReorderValidator = vine.compile(
    vine.object({ ids: vine.array(id()).maxLength(MAX_PINNED_POSTS).distinct() }),
);

/** `GET /admin/posts/{id}/versions`: TableView grammar, newest first. */
export const adminPostVersionsListValidator = adminPostVersionsView.compileStrict({ defaultLimit: 20, maxLimit: 100 });

/** `GET /admin/posts/{id}/versions/{versionId}?compare=draft|live|<versionId>`. */
export const postVersionCompareValidator = vine.compile(
    vine.object({
        compare: vine
            .string()
            .trim()
            .regex(/^(draft|live|[1-9]\d{0,17})$/)
            .optional(),
    }),
);
