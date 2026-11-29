import vine from "@vinejs/vine";

/**
 * Bulk drag-and-drop ordering payloads. Every orderable admin list persists its order the same way:
 * the ids in their new display order. See `#services/reorder_service`.
 */
const orderedIds = () => vine.array(vine.number().withoutDecimals().min(1)).minLength(1).maxLength(500).distinct();

/** `POST …/reorder` for a flat list whose sibling set is implied by the route (every gateway, an attribute's terms). */
export const adminReorderValidator = vine.compile(vine.object({ ids: orderedIds() }));

/** `POST /api/v1/admin/tax-rates/reorder` — the rates of one tax class. */
export const adminTaxRateReorderValidator = vine.compile(
    vine.object({
        tax_class_id: vine.number().withoutDecimals().min(1),
        ids: orderedIds(),
    }),
);

/** `POST /api/v1/admin/categories/reorder` — the children of one parent (`null` = the roots). */
export const adminCategoryReorderValidator = vine.compile(
    vine.object({
        parent_id: vine.number().withoutDecimals().min(1).nullable(),
        ids: orderedIds(),
    }),
);
