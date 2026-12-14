import vine from "@vinejs/vine";

import {
    MAX_POST_CATEGORIES,
    POST_CATEGORY_DESCRIPTION_MAX,
    POST_CATEGORY_NAME_MAX,
    POST_CATEGORY_SEO_DESCRIPTION_MAX,
    POST_CATEGORY_SEO_TITLE_MAX,
    POST_TAG_NAME_MAX,
} from "#services/posts/post_rules";
import { adminPostTagsView } from "#table_views/admin/post_tags";

/**
 * Request shapes of the blog taxonomy routes (blog spec §3.3): categories (a tree ordered only by
 * drag-and-drop reorder) and tags. Text rules beyond lengths (no markup, no bidi overrides) and the
 * slug rules run in the service, so they answer with field-level `E_POST_*` codes.
 */

const id = () => vine.number().withoutDecimals().min(1);

const optionalText = (max: number) => vine.string().trim().maxLength(max).optional().nullable();

const localeText = (max: number) => vine.object({ fa: optionalText(max), en: optionalText(max) }).optional();

const seoLocale = vine
    .object({
        title: optionalText(POST_CATEGORY_SEO_TITLE_MAX),
        description: optionalText(POST_CATEGORY_SEO_DESCRIPTION_MAX),
    })
    .optional();

const categoryName = vine.object({
    fa: vine.string().trim().minLength(1).maxLength(POST_CATEGORY_NAME_MAX),
    en: optionalText(POST_CATEGORY_NAME_MAX),
});

/** `POST /admin/post-categories` (`AdminPostCategoryWrite`, `name.fa` required). */
export const createPostCategoryValidator = vine.compile(
    vine.object({
        name: categoryName.clone(),
        slug: vine.string().trim().maxLength(200).optional().nullable(),
        parent_id: id().optional().nullable(),
        description: localeText(POST_CATEGORY_DESCRIPTION_MAX),
        seo: vine.object({ fa: seoLocale, en: seoLocale }).optional(),
        cover_media_id: id().optional().nullable(),
        noindex: vine.boolean().optional(),
    }),
);

/** `PATCH /admin/post-categories/{id}`: every field optional; the place in the tree moves only by reorder. */
export const updatePostCategoryValidator = vine.compile(
    vine.object({
        name: vine
            .object({
                fa: vine.string().trim().minLength(1).maxLength(POST_CATEGORY_NAME_MAX).optional(),
                en: optionalText(POST_CATEGORY_NAME_MAX),
            })
            .optional(),
        slug: vine.string().trim().minLength(1).maxLength(200).optional(),
        description: localeText(POST_CATEGORY_DESCRIPTION_MAX),
        seo: vine.object({ fa: seoLocale, en: seoLocale }).optional(),
        cover_media_id: id().optional().nullable(),
        noindex: vine.boolean().optional(),
    }),
);

/**
 * `POST /admin/post-categories/reorder` (`AdminPostCategoryReorder`): one drop in the tree, the
 * product category shape. `ids` is the full child list of `parent_id` (`null` = the roots) in its
 * new order, including a category dragged in from another parent.
 */
export const postCategoryReorderValidator = vine.compile(
    vine.object({
        parent_id: id().nullable(),
        ids: vine.array(id()).minLength(1).maxLength(MAX_POST_CATEGORIES).distinct(),
    }),
);

const tagName = vine.object({
    fa: vine.string().trim().minLength(1).maxLength(POST_TAG_NAME_MAX),
    en: optionalText(POST_TAG_NAME_MAX),
});

/** `GET /admin/post-tags`: TableView grammar plus the folded search `q`. */
export const adminPostTagsListValidator = adminPostTagsView.compileStrict({
    extras: { q: vine.string().trim().maxLength(120).optional() },
    maxLimit: 500,
});

/** `POST /admin/post-tags` (`AdminPostTagWrite`, `name.fa` required). */
export const createPostTagValidator = vine.compile(
    vine.object({
        name: tagName.clone(),
        slug: vine.string().trim().maxLength(200).optional().nullable(),
    }),
);

/** `PATCH /admin/post-tags/{id}`. */
export const updatePostTagValidator = vine.compile(
    vine.object({
        name: vine
            .object({
                fa: vine.string().trim().minLength(1).maxLength(POST_TAG_NAME_MAX).optional(),
                en: optionalText(POST_TAG_NAME_MAX),
            })
            .optional(),
        slug: vine.string().trim().minLength(1).maxLength(200).optional(),
    }),
);

/** `POST /admin/post-tags/{id}/merge`. */
export const mergePostTagValidator = vine.compile(vine.object({ into_id: id() }));
