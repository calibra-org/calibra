import vine from "@vinejs/vine";

import { COLLECTION_RULE_SORTS, MAX_RULE_LIMIT } from "#services/merchandising/collection_rules";
import { COLLECTION_LOCALES, MAX_COLLECTION_ITEMS } from "#services/merchandising/collection_service";

/**
 * Collection write payloads. Shape checks live here; the cross-field rules (slug format and
 * uniqueness, the image and products belonging to this shop, a Persian title) are checked by
 * `#services/merchandising/collection_service` so they answer with stable `collection.*` rule codes.
 */

const id = () => vine.number().withoutDecimals().min(1);
const ids = () => vine.array(id()).maxLength(200).distinct();
const money = () => vine.number().withoutDecimals().min(0).max(Number.MAX_SAFE_INTEGER);

const translation = vine.object({
    locale: vine.enum(COLLECTION_LOCALES),
    title: vine.string().trim().maxLength(160),
    description: vine.string().trim().maxLength(4000).nullable().optional(),
});

/** The rule-collection filter set (see `CollectionRules`). Every key is optional. */
export const collectionRulesSchema = vine.object({
    category_ids: ids().optional(),
    brand_ids: ids().optional(),
    tag_ids: ids().optional(),
    attribute_term_ids: ids().optional(),
    min_price: money().nullable().optional(),
    max_price: money().nullable().optional(),
    min_discount: vine.number().withoutDecimals().min(1).max(99).nullable().optional(),
    featured: vine.boolean().optional(),
    in_stock: vine.boolean().optional(),
    on_deal: vine.boolean().optional(),
    on_sale: vine.boolean().optional(),
    sort: vine.enum(COLLECTION_RULE_SORTS).optional(),
    limit: vine.number().withoutDecimals().min(1).max(MAX_RULE_LIMIT).optional(),
});

const common = {
    slug: vine.string().trim().minLength(1).maxLength(120),
    type: vine.enum(["manual", "rule"] as const),
    rules: collectionRulesSchema.optional(),
    image_media_id: id().nullable().optional(),
    is_public: vine.boolean().optional(),
    show_on_home: vine.boolean().optional(),
    translations: vine.array(translation).maxLength(COLLECTION_LOCALES.length).optional(),
    product_ids: vine.array(id()).maxLength(MAX_COLLECTION_ITEMS).distinct().optional(),
};

/** `POST /api/v1/admin/collections` — a new collection joins the end of the list. */
export const adminCollectionCreateValidator = vine.compile(vine.object(common));

/** `PATCH /api/v1/admin/collections/:id` — partial; `product_ids` replaces the hand-picked items in order. */
export const adminCollectionUpdateValidator = vine.compile(
    vine.object({
        ...common,
        slug: common.slug.optional(),
        type: common.type.optional(),
    }),
);

/** `POST /api/v1/admin/collections/reorder` — every collection, in its new order. */
export const adminCollectionReorderValidator = vine.compile(
    vine.object({ ids: vine.array(id()).minLength(1).maxLength(1000).distinct() }),
);

/** `POST /api/v1/admin/collections/preview` — what a rule set matches right now. */
export const adminCollectionPreviewValidator = vine.compile(vine.object({ rules: collectionRulesSchema }));
