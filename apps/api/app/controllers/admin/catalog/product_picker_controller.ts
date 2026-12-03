import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import {
    PICKER_MAX_IDS,
    PICKER_MAX_LIMIT,
    PICKER_STATUSES,
    PICKER_TYPES,
    pickerVariations,
    searchPickerProducts,
} from "#services/catalog/product_picker";

/** A comma-joined (or repeated) list, trimmed, empties dropped. */
const csv = () =>
    vine.any().transform((value): string[] => {
        if (value === undefined || value === null || value === "") return [];
        const list = Array.isArray(value) ? value : String(value).split(",");
        return list.map((entry) => String(entry).trim()).filter((entry) => entry.length > 0);
    });

/**
 * Not a TableView: this is a ranked search (the order is relevance, never a client-chosen column),
 * so it takes `page` / `limit` with the same meaning and envelope but no `sort[]` / `filter[]`.
 */
const pickerValidator = vine.compile(
    vine.object({
        q: vine.string().trim().maxLength(120).optional(),
        page: vine.number().withoutDecimals().min(1).max(1000).optional(),
        limit: vine.number().withoutDecimals().min(1).max(PICKER_MAX_LIMIT).optional(),
        ids: csv().optional(),
        status: csv().optional(),
        type: csv().optional(),
        in_stock: vine.boolean().optional(),
        category: vine.number().withoutDecimals().min(1).optional(),
    }),
);

function onlyKnown(values: string[] | undefined, known: readonly string[]): string[] | undefined {
    if (values === undefined) return undefined;
    return values.filter((value) => known.includes(value));
}

/**
 * The admin product picker (`ProductPicker` in the admin): `GET /admin/products/picker` searches,
 * suggests or describes ids with a lean row (`#services/catalog/product_picker`), and
 * `GET /admin/products/:id/picker-variations` lists a product's versions for order lines.
 */
export default class AdminProductPickerController {
    async index(ctx: HttpContext) {
        const params = await pickerValidator.validate(ctx.request.qs());
        const ids = (params.ids ?? [])
            .map((value) => Number(value))
            .filter((value) => Number.isSafeInteger(value) && value > 0)
            .slice(0, PICKER_MAX_IDS);
        return searchPickerProducts({
            q: params.q,
            page: params.page,
            limit: params.limit,
            ids: params.ids === undefined ? undefined : ids,
            status: onlyKnown(params.status, PICKER_STATUSES),
            type: onlyKnown(params.type, PICKER_TYPES),
            inStock: params.in_stock,
            category: params.category,
            locale: ctx.i18n.locale,
        });
    }

    async variations(ctx: HttpContext) {
        const id = Number(ctx.params.id);
        if (!Number.isSafeInteger(id) || id <= 0) throw new ResourceNotFoundException("product not found");
        const data = await pickerVariations(id, ctx.i18n.locale);
        if (data === null) throw new ResourceNotFoundException("product not found");
        return { data };
    }
}
