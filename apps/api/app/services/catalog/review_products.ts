import { pickVariantUrl } from "#services/media_variants";
import { currentTrx } from "#services/tenant_context";

/** What the admin's review list shows about a review's product: its name, link and thumbnail. */
export interface ReviewProductSummary {
    id: number;
    translations: { locale: string; name: string; slug: string }[];
    image_url: string | null;
}

interface SummaryRow {
    id: string | number;
    translations: { locale: string; name: string | null; slug: string | null }[] | null;
    image: { url: string | null; attributes: unknown } | null;
}

/**
 * One statement for every product on a page of reviews: each product's per-locale name and slug,
 * and its first image's thumbnail. Replaces the admin's 500-product lookup (12.9 MB) that only
 * existed to put a name next to each review (docs/performance-round-2.md, F6 and D6). Soft-deleted
 * products keep their names, so an old review still says what it was about. Runs on the request
 * transaction (RLS); ids outside this shop simply return nothing.
 */
export async function reviewProductSummaries(productIds: readonly number[]): Promise<Map<number, ReviewProductSummary>> {
    const ids = [...new Set(productIds.filter((id) => Number.isSafeInteger(id) && id > 0))];
    const out = new Map<number, ReviewProductSummary>();
    if (ids.length === 0) return out;

    const result = await currentTrx().rawQuery<{ rows: SummaryRow[] }>(
        `SELECT p.id,
                (SELECT json_agg(json_build_object('locale', t.locale, 'name', t.name, 'slug', t.slug) ORDER BY t.locale)
                   FROM product_translations t
                  WHERE t.product_id = p.id) AS translations,
                (SELECT json_build_object('url', m.url, 'attributes', m.attributes)
                   FROM product_images pi
                   JOIN media m ON m.id = pi.media_id
                  WHERE pi.product_id = p.id
                  ORDER BY pi.position ASC, pi.id ASC
                  LIMIT 1) AS image
           FROM products p
          WHERE p.id = ANY(?::bigint[])`,
        /** One array literal: Knex would expand a JS array binding into a list of placeholders. */
        [`{${ids.join(",")}}`],
    );

    for (const row of result.rows) {
        out.set(Number(row.id), {
            id: Number(row.id),
            translations: (row.translations ?? []).map((t) => ({ locale: t.locale, name: t.name ?? "", slug: t.slug ?? "" })),
            image_url: pickVariantUrl(row.image, "thumbnail"),
        });
    }
    return out;
}
