import vine from "@vinejs/vine";

import { PAGE_BULK_ACTIONS, PAGE_BULK_MAX } from "#services/pages/page_rules";
import { adminPagesView } from "#table_views/admin/pages";

/**
 * Request shapes of Pages (spec §6.3). Text rules beyond lengths (no markup, no bidi overrides) and
 * the slug rules run in the service, so they answer with the field-level `E_PAGE_*` codes.
 */

const PRESETS = ["blank", "about", "contact", "faq", "terms", "privacy", "returns", "shipping", "landing"] as const;

const title = vine.object({
    fa: vine.string().trim().minLength(1).maxLength(120),
    en: vine.string().trim().maxLength(120).optional().nullable(),
});

/** `GET /admin/pages`: TableView grammar plus the status tab and the search. */
export const adminPagesListValidator = adminPagesView.compileStrict({
    extras: {
        q: vine.string().trim().maxLength(120).optional(),
        status: vine.enum(["all", "published", "hidden", "draft", "trash"] as const).optional(),
    },
});

/** `POST /admin/pages` (`AdminPageCreate`). */
export const createPageValidator = vine.compile(
    vine.object({
        preset: vine.enum(PRESETS),
        title,
        slug: vine.string().trim().maxLength(200).optional().nullable(),
    }),
);

/** `POST /composer/pages` (`ComposerPageCreate`). */
export const composerCreatePageValidator = vine.compile(vine.object({ preset: vine.enum(PRESETS), title }));

const seoLocale = vine
    .object({
        title: vine.string().trim().maxLength(120).optional().nullable(),
        description: vine.string().trim().maxLength(320).optional().nullable(),
    })
    .optional();

/** `PATCH /admin/pages/{id}` (`AdminPageUpdate`). */
export const updatePageValidator = vine.compile(
    vine.object({
        title: vine
            .object({
                fa: vine.string().trim().minLength(1).maxLength(120).optional(),
                en: vine.string().trim().maxLength(120).optional().nullable(),
            })
            .optional(),
        slug: vine.string().trim().minLength(1).maxLength(200).optional(),
        seo: vine.object({ fa: seoLocale, en: seoLocale }).optional(),
        noindex: vine.boolean().optional(),
        og_image_id: vine.number().withoutDecimals().positive().optional().nullable(),
    }),
);

/** `POST /admin/pages/{id}/visibility` (`AdminPageVisibility`). */
export const visibilityValidator = vine.compile(vine.object({ visible: vine.boolean() }));

/** `POST /admin/pages/bulk` (`AdminPageBulk`): one action on up to {@link PAGE_BULK_MAX} distinct pages. */
export const pageBulkValidator = vine.compile(
    vine.object({
        action: vine.enum(PAGE_BULK_ACTIONS),
        ids: vine.array(vine.number().withoutDecimals().min(1)).minLength(1).maxLength(PAGE_BULK_MAX).distinct(),
    }),
);

/** `POST /admin/pages/recommended` (`AdminPageRecommended`): the preset keys to create; all recommended when omitted. */
export const pageRecommendedValidator = vine.compile(
    vine.object({
        presets: vine.array(vine.string().trim().minLength(1).maxLength(64)).minLength(1).maxLength(50).distinct().optional(),
    }),
);

/** `GET /admin/pages/slug-check`. */
export const slugCheckValidator = vine.compile(
    vine.object({
        slug: vine.string().maxLength(200),
        page_id: vine.number().withoutDecimals().positive().optional(),
    }),
);

const revision = vine.number().withoutDecimals().min(0);

/** `PUT /composer/pages/{id}/design` (`ComposerPageDraftWrite`). */
export const pageDraftWriteValidator = vine.compile(vine.object({ base_revision: revision, document: vine.any() }));

/** `POST /composer/pages/{id}/design/discard`, `…/versions/{vid}/restore`. */
export const pageBaseRevisionValidator = vine.compile(vine.object({ base_revision: revision }));

/** `POST /composer/pages/{id}/publish` (`ComposerPagePublish`). */
export const pagePublishValidator = vine.compile(
    vine.object({
        base_revision: revision,
        note: vine.string().trim().maxLength(200).optional().nullable(),
        show: vine.boolean().optional(),
        design_base_revision: revision.clone().optional(),
        /** ISO 8601 instant with an offset (`2026-12-24T08:30:00Z`); read in the controller. */
        publish_at: vine.string().trim().maxLength(40).optional().nullable(),
    }),
);
