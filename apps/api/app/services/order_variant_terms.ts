import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { currentTrx } from "#services/tenant_context";

/** One chosen value of a variable product's line, by name: «رنگ: مشکی». */
export interface VariantTerm {
    attribute: string;
    term: string;
}

/** The key under `order_line_items.attributes_snapshot` that holds a line's {@link VariantTerm}s. */
export const VARIANT_TERMS_KEY = "variant_terms";

/**
 * The terms a variation was sold with, by name in `locale` (falling back to any translation), in
 * attribute order. Returned per variation id; ids with no attributes are absent.
 */
export async function resolveVariantTerms(
    variationIds: readonly (number | bigint)[],
    locale = "fa",
    client?: TransactionClientContract,
): Promise<Map<number, VariantTerm[]>> {
    const out = new Map<number, VariantTerm[]>();
    const ids = [...new Set(variationIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))];
    if (ids.length === 0) return out;
    const runner = client ?? currentTrx();
    const result = await runner.rawQuery<{
        rows: { variation_id: string | number; attribute: string | null; term: string | null }[];
    }>(
        `SELECT
            va.variation_id,
            COALESCE(
                (SELECT name FROM product_attribute_translations WHERE attribute_id = va.attribute_id AND locale = ? LIMIT 1),
                (SELECT name FROM product_attribute_translations WHERE attribute_id = va.attribute_id ORDER BY locale LIMIT 1)
            ) AS attribute,
            COALESCE(
                (SELECT name FROM product_attribute_term_translations WHERE term_id = va.term_id AND locale = ? LIMIT 1),
                (SELECT name FROM product_attribute_term_translations WHERE term_id = va.term_id ORDER BY locale LIMIT 1)
            ) AS term
         FROM product_variation_attributes va
         WHERE va.variation_id = ANY (?::bigint[])
         ORDER BY va.variation_id, va.attribute_id`,
        [locale, locale, ids],
    );
    for (const row of result.rows) {
        if (row.term === null) continue;
        const id = Number(row.variation_id);
        const list = out.get(id) ?? [];
        list.push({ attribute: row.attribute ?? "", term: row.term });
        out.set(id, list);
    }
    return out;
}

/** The {@link VariantTerm}s stored in a line's snapshot, or `null` when it has none (an older order). */
export function snapshotVariantTerms(snapshot: unknown): VariantTerm[] | null {
    if (snapshot === null || typeof snapshot !== "object") return null;
    const value = (snapshot as Record<string, unknown>)[VARIANT_TERMS_KEY];
    if (!Array.isArray(value)) return null;
    const terms = value.filter(
        (item): item is VariantTerm =>
            item !== null &&
            typeof item === "object" &&
            typeof (item as VariantTerm).term === "string" &&
            (item as VariantTerm).term !== "",
    );
    return terms.length === 0 ? null : terms;
}

/** «مشکی / ۱۲۸GB»: the term names joined in attribute order, or `null` for a simple product's line. */
export function variantLabel(terms: readonly VariantTerm[] | null | undefined): string | null {
    if (terms === null || terms === undefined || terms.length === 0) return null;
    return terms.map((item) => item.term).join(" / ");
}

/** A line snapshot carrying its variation's terms (an existing snapshot's other keys are kept). */
export function withVariantTerms(
    snapshot: Record<string, unknown> | null | undefined,
    terms: VariantTerm[] | undefined,
): Record<string, unknown> {
    const base = snapshot ?? {};
    if (terms === undefined || terms.length === 0) return base;
    return { ...base, [VARIANT_TERMS_KEY]: terms };
}
