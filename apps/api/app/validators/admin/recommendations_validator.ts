import vine from "@vinejs/vine";

import { MAX_EXCLUSIONS, MAX_HEADLINE } from "#services/recs/merchant_controls";

const idList = () => vine.array(vine.number().withoutDecimals().positive()).maxLength(MAX_EXCLUSIONS).optional();

/** `PATCH /admin/recommendations/settings`: any of the three exclusion lists (a list replaces the stored one). */
export const recsSettingsValidator = vine.compile(
    vine.object({
        excluded_product_ids: idList(),
        excluded_category_ids: idList(),
        excluded_brand_ids: idList(),
    }),
);

/** `PATCH /admin/recommendations/products/:id`: the automatic-suggestions switch. */
export const recsProductValidator = vine.compile(
    vine.object({
        automatic: vine.boolean(),
    }),
);

const headlineText = () => vine.string().trim().maxLength(MAX_HEADLINE).nullable().optional();

/** `PATCH /admin/recommendations/categories/:id`: the card headline, per language (absent = keep, null or "" = clear). */
export const recsCategoryValidator = vine.compile(
    vine.object({
        headline: vine.object({
            fa: headlineText(),
            en: headlineText(),
        }),
    }),
);
