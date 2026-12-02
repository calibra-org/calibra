import { pickVariantUrl } from "#services/media_variants";
import { currentTrx } from "#services/tenant_context";

/** What an admin list needs to show a product it mentions: its name and slug per locale and a thumbnail. */
export interface ProductSummary {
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
 * One statement for a whole page of products: each one's per-locale name and slug, and its first
 * image's thumbnail. The admin review list embeds it (it replaced a 500-product, 12.9 MB lookup that
 * only put a name next to each review), and so does the products list's summary view
 * (docs/performance-round-2.md, D6 and D7). Soft-deleted products keep their names, so an old review
 * still says what it was about. Runs on the request transaction (RLS); ids outside this shop simply
 * return nothing.
 */
export async function productSummaries(productIds: readonly number[]): Promise<Map<number, ProductSummary>> {
    const ids = [...new Set(productIds.filter((id) => Number.isSafeInteger(id) && id > 0))];
    const out = new Map<number, ProductSummary>();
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
