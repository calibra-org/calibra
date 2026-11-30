import type { RefResolver } from "@calibra/composer";

import Collection from "#models/collection";
import Media from "#models/media";
import ProductCategory from "#models/product_category";
import { currentTenantId } from "#services/tenant_context";

/**
 * The API's {@link RefResolver}: which referenced ids exist in THIS shop and are usable. Every query
 * rides the request transaction (RLS) and filters on the tenant explicitly on top, so another
 * shop's media / collection / category id is "not found", never a leak.
 */
export const apiRefResolver: RefResolver = {
    async media(ids) {
        const rows = await Media.query()
            .whereIn("id", ids)
            .where("tenant_id", String(currentTenantId()))
            .where("mime", "like", "image/%");
        return new Set(rows.map((row) => Number(row.id)));
    },
    async collections(ids) {
        const rows = await Collection.query()
            .whereIn("id", ids)
            .where("tenant_id", String(currentTenantId()))
            .where("is_public", true);
        return new Set(rows.map((row) => Number(row.id)));
    },
    async categories(ids) {
        const rows = await ProductCategory.query().whereIn("id", ids).where("tenant_id", String(currentTenantId()));
        return new Set(rows.map((row) => Number(row.id)));
    },
};

/** Public facts about referenced entities, keyed by id, for rendering (storefront + editor). */
export interface ResolvedRefs {
    media: Record<string, { url: string; width: number | null; height: number | null; mime: string | null }>;
    collections: Record<string, { id: number; slug: string; title: string }>;
    categories: Record<string, { id: number; slug: string; name: string }>;
}

/** Resolves the referenced ids of a document for rendering in `locale` (missing ones are absent). */
export async function resolveRefs(
    refs: { media: number[]; collections: number[]; categories: number[] },
    locale: string,
): Promise<ResolvedRefs> {
    const tenant = String(currentTenantId());
    const out: ResolvedRefs = { media: {}, collections: {}, categories: {} };
    const [media, collections, categories] = await Promise.all([
        refs.media.length ? Media.query().whereIn("id", refs.media).where("tenant_id", tenant) : Promise.resolve([]),
        refs.collections.length
            ? Collection.query()
                  .whereIn("id", refs.collections)
                  .where("tenant_id", tenant)
                  .where("is_public", true)
                  .preload("translations")
            : Promise.resolve([]),
        refs.categories.length
            ? ProductCategory.query().whereIn("id", refs.categories).where("tenant_id", tenant).preload("translations")
            : Promise.resolve([]),
    ]);
    for (const row of media) {
        out.media[String(row.id)] = {
            url: row.url,
            width: row.width ?? null,
            height: row.height ?? null,
            mime: row.mime ?? null,
        };
    }
    for (const row of collections) {
        const translation = row.translations.find((t) => t.locale === locale) ?? row.translations.find((t) => t.locale === "fa");
        out.collections[String(row.id)] = { id: Number(row.id), slug: row.slug, title: translation?.title ?? row.slug };
    }
    for (const row of categories) {
        const translation = row.translations.find((t) => t.locale === locale) ?? row.translations.find((t) => t.locale === "fa");
        out.categories[String(row.id)] = {
            id: Number(row.id),
            slug: translation?.slug ?? String(row.id),
            name: translation?.name ?? "",
        };
    }
    return out;
}
