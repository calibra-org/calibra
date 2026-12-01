import type { CollectedRefs, RefResolver } from "@calibra/composer";
import type { LinkEntities, LinkRef } from "@calibra/links";

import Collection from "#models/collection";
import Media from "#models/media";
import ProductCategory from "#models/product_category";
import { linkEntities, linkStates } from "#services/links/link_service";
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
    links: (refs) => linkStates(refs),
};

/** Public facts about referenced entities, keyed by id, for rendering (storefront + editor). */
export interface ResolvedRefs {
    media: Record<string, { url: string; width: number | null; height: number | null; mime: string | null }>;
    collections: Record<string, { id: number; slug: string; title: string }>;
    categories: Record<string, { id: number; slug: string; name: string }>;
    /** Link targets keyed `kind:id` (slug + name in the request locale, and whether shoppers can open them). */
    links: LinkEntities;
}

/** The ids a validated document references, deduped, in the shape {@link resolveRefs} takes. */
export function refIds(refs: CollectedRefs): { media: number[]; collections: number[]; categories: number[]; links: LinkRef[] } {
    const unique = (list: { id: number }[]) => [...new Set(list.map((ref) => ref.id))];
    const links = new Map(refs.links.map((ref) => [`${ref.kind}:${ref.id}`, { kind: ref.kind, id: ref.id }]));
    return {
        media: unique(refs.media),
        collections: unique(refs.collections),
        categories: unique(refs.categories),
        links: [...links.values()],
    };
}

/**
 * Resolves the referenced ids of a document for rendering in `locale` (missing ones are absent).
 * `publicOnly` (every shopper-facing payload) leaves out link targets shoppers cannot open: a
 * never-published, hidden or trashed page, a draft product… render exactly like a missing one, and
 * their slugs and titles never reach the public. The editor keeps them (it warns about them).
 */
export async function resolveRefs(
    refs: { media: number[]; collections: number[]; categories: number[]; links?: LinkRef[] },
    locale: string,
    options: { publicOnly?: boolean } = {},
): Promise<ResolvedRefs> {
    const tenant = String(currentTenantId());
    const out: ResolvedRefs = { media: {}, collections: {}, categories: {}, links: {} };
    const [media, collections, categories, links] = await Promise.all([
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
        refs.links?.length ? linkEntities(refs.links, locale) : Promise.resolve<LinkEntities>({}),
    ]);
    out.links = options.publicOnly ? Object.fromEntries(Object.entries(links).filter(([, entity]) => entity.published)) : links;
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
