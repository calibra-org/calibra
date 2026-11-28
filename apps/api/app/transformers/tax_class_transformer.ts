import { BaseTransformer } from "@adonisjs/core/transformers";

import type TaxClass from "#models/tax_class";

export default class TaxClassTransformer extends BaseTransformer<TaxClass> {
    toObject() {
        const t = this.resource;
        return {
            id: Number(t.id),
            slug: t.slug,
            name: t.name,
        };
    }

    forAdmin() {
        const t = this.resource;
        return {
            ...this.toObject(),
            rate_count: readRateCount(t),
            created_at: t.createdAt?.toISO(),
            updated_at: t.updatedAt?.toISO(),
        };
    }
}

/** `$extras.rate_count` is present only when the query ran `withCount("rates")`; `null` otherwise. */
function readRateCount(row: TaxClass): number | null {
    const extras = (row as unknown as { $extras?: { rate_count?: number | string | null } }).$extras;
    const value = extras?.rate_count;
    return value === undefined || value === null ? null : Number(value);
}
