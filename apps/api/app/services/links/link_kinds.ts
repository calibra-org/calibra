import i18nManager from "@adonisjs/i18n/services/main";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import {
    escapeLike,
    foldSearchText,
    LINK_VERSION,
    type LinkEntity,
    type LinkKind,
    type LinkTarget,
    type LinkValue,
    linkKey,
    PAGE_KEYS,
    type PageKey,
    profileFor,
    refKey,
    resolveHref,
} from "@raayti/links";

import { pickVariantUrl } from "#services/media_variants";
import { foldSql, tokenClauses } from "#services/search/fold_sql";

/**
 * The API side of the link kind registry (`@raayti/links` holds the model + URL rules). Each kind
 * says how to search it, what to suggest with an empty query, how to describe ids for chips, and
 * how to find a row from a pasted slug. Every query runs on the request transaction (RLS) AND filters
 * on the tenant explicitly, so another shop's ids are simply not found.
 *
 * Search is Postgres today: `translate()` folds names with the same table the browser ranks with
 * (`SEARCH_FOLD` / `SEARCH_DROP`), and every query word must match. The ranking itself runs in
 * `link_service.ts` over the candidates the kinds return. A Meilisearch-backed product search can
 * replace `product.search` alone without touching anything else (the seam is {@link ServerLinkKind}).
 */

export interface KindContext {
    trx: TransactionClientContract;
    tenantId: string;
    locale: string;
    template: string;
}

/** A target plus what the storefront needs to build its URL. */
export interface ResolvedTarget {
    target: LinkTarget;
    entity: LinkEntity | null;
}

export interface ServerLinkKind {
    kind: LinkKind;
    /** Candidates matching every token (at most `limit`, roughly best first). */
    search?(context: KindContext, tokens: string[], limit: number): Promise<ResolvedTarget[]>;
    /** What to offer before anything is typed. */
    suggest?(context: KindContext, limit: number): Promise<ResolvedTarget[]>;
    /** Describes ids of this kind; missing ids are absent from the map. */
    resolve?(context: KindContext, ids: number[]): Promise<Map<number, ResolvedTarget>>;
    /** The id behind a slug from a pasted path. */
    lookup?(context: KindContext, slug: string): Promise<number | null>;
}

/** A prefix match sorts first (cheap SQL pre-rank so the per-kind limit keeps the best rows). */
function prefixRank(expression: string, tokens: string[]): { sql: string; bindings: string[] } {
    return { sql: `case when ${foldSql(expression)} like ? then 0 else 1 end`, bindings: [`${escapeLike(tokens.join(" "))}%`] };
}

function link(kind: LinkKind, fields: Record<string, unknown>): LinkValue {
    return { v: LINK_VERSION, kind, ...fields } as LinkValue;
}

/** Builds a target for an entity row, with its storefront path on the shop's template. */
function entityTarget(
    context: KindContext,
    kind: "product" | "category" | "brand" | "tag" | "collection" | "shop_page" | "post" | "post_category",
    row: { id: number; label: string; slug: string; published: boolean; secondary?: string | null; thumbnail?: string | null },
    extra: Partial<LinkTarget> = {},
): ResolvedTarget {
    const value = link(kind, { id: row.id });
    const entity: LinkEntity = { slug: row.slug, label: row.label, published: row.published };
    const path = resolveHref(value, {
        template: context.template,
        entities: { [refKey(kind, row.id)]: { ...entity, published: true } },
    });
    return {
        entity,
        target: {
            key: linkKey(value),
            kind,
            link: value,
            label: row.label,
            secondary: row.secondary ?? null,
            path,
            thumbnail: row.thumbnail ?? null,
            published: row.published,
            ...extra,
        },
    };
}

function thumbnailOf(url: string | null, attributes: unknown): string | null {
    if (!url) return null;
    return pickVariantUrl({ url, attributes }, "thumbnail");
}

/** Taxonomy tables share one shape: `<table>` + `<table>_translations (<fk>, locale, name, slug)`. */
interface TaxonomySpec {
    kind: "category" | "brand" | "tag";
    table: string;
    translations: string;
    fk: string;
    image: boolean;
    order: string;
}

const TAXONOMIES: Record<"category" | "brand" | "tag", TaxonomySpec> = {
    category: {
        kind: "category",
        table: "product_categories",
        translations: "product_category_translations",
        fk: "category_id",
        image: true,
        order: "menu_order",
    },
    brand: {
        kind: "brand",
        table: "product_brands",
        translations: "product_brand_translations",
        fk: "brand_id",
        image: true,
        order: "menu_order",
    },
    tag: {
        kind: "tag",
        table: "product_tags",
        translations: "product_tag_translations",
        fk: "tag_id",
        image: false,
        order: "menu_order",
    },
};

interface TaxonomyRow {
    id: number | string;
    name: string | null;
    slug: string | null;
    fa_name: string | null;
    fa_slug: string | null;
    parent_name?: string | null;
    has_children?: boolean | null;
    parent_id?: number | string | null;
    image_url?: string | null;
    image_attributes?: unknown;
}

function taxonomyQuery(context: KindContext, spec: TaxonomySpec) {
    const query = context.trx
        .from(`${spec.table} as e`)
        .leftJoin(`${spec.translations} as t`, (join) => join.on(`t.${spec.fk}`, "e.id").andOnVal("t.locale", context.locale))
        .leftJoin(`${spec.translations} as f`, (join) => join.on(`f.${spec.fk}`, "e.id").andOnVal("f.locale", "fa"))
        .where("e.tenant_id", context.tenantId)
        .select("e.id", "t.name", "t.slug", "f.name as fa_name", "f.slug as fa_slug");
    if (spec.image) {
        query
            .leftJoin("media as m", (join) => join.on("m.id", "e.image_media_id").andOn("m.tenant_id", "e.tenant_id"))
            .select("m.url as image_url", "m.attributes as image_attributes");
    }
    if (spec.kind === "category") {
        query
            .leftJoin(`${spec.translations} as pt`, (join) =>
                join.on(`pt.${spec.fk}`, "e.parent_id").andOnVal("pt.locale", context.locale),
            )
            .select("e.parent_id", "pt.name as parent_name")
            .select(
                context.trx.raw(
                    "exists (select 1 from product_categories k where k.parent_id = e.id and k.tenant_id = e.tenant_id) as has_children",
                ),
            );
    }
    return query;
}

function taxonomyTarget(context: KindContext, spec: TaxonomySpec, row: TaxonomyRow): ResolvedTarget {
    const id = Number(row.id);
    const label = row.name || row.fa_name || row.slug || row.fa_slug || `#${id}`;
    return entityTarget(
        context,
        spec.kind,
        {
            id,
            label,
            slug: row.slug || row.fa_slug || String(id),
            published: true,
            secondary: row.parent_name ?? null,
            thumbnail: thumbnailOf(row.image_url ?? null, row.image_attributes),
        },
        spec.kind === "category" ? { has_children: Boolean(row.has_children) } : {},
    );
}

function taxonomyKind(spec: TaxonomySpec): ServerLinkKind {
    return {
        kind: spec.kind,
        async search(context, tokens, limit) {
            const match = tokenClauses("s.name || ' ' || s.slug", tokens);
            const rank = prefixRank("t.name", tokens);
            const rows = (await taxonomyQuery(context, spec)
                .whereExists((sub) =>
                    sub.from(`${spec.translations} as s`).whereColumn(`s.${spec.fk}`, "e.id").whereRaw(match.sql, match.bindings),
                )
                .orderByRaw(rank.sql, rank.bindings)
                .orderBy(`e.${spec.order}`, "asc")
                .orderBy("e.id", "asc")
                .limit(limit)) as TaxonomyRow[];
            return rows.map((row) => taxonomyTarget(context, spec, row));
        },
        async suggest(context, limit) {
            const query = taxonomyQuery(context, spec).orderBy(`e.${spec.order}`, "asc").orderBy("e.id", "asc").limit(limit);
            if (spec.kind === "category") query.whereNull("e.parent_id");
            return ((await query) as TaxonomyRow[]).map((row) => taxonomyTarget(context, spec, row));
        },
        async resolve(context, ids) {
            const rows = (await taxonomyQuery(context, spec).whereIn("e.id", ids)) as TaxonomyRow[];
            return new Map(rows.map((row) => [Number(row.id), taxonomyTarget(context, spec, row)]));
        },
        async lookup(context, slug) {
            const row = (await context.trx
                .from(spec.translations)
                .where("tenant_id", context.tenantId)
                .where("slug", slug)
                .orderByRaw("case when locale = ? then 0 else 1 end", [context.locale])
                .select(spec.fk)
                .first()) as Record<string, number | string> | null;
            return row ? Number(row[spec.fk]) : null;
        },
    };
}

/** Children of `parent` (or the top level), in menu order: the picker's category tree. */
export async function categoryChildren(context: KindContext, parent: number | null, limit: number): Promise<ResolvedTarget[]> {
    const spec = TAXONOMIES.category;
    const query = taxonomyQuery(context, spec).orderBy("e.menu_order", "asc").orderBy("e.id", "asc").limit(limit);
    if (parent === null) query.whereNull("e.parent_id");
    else query.where("e.parent_id", parent);
    return ((await query) as TaxonomyRow[]).map((row) => taxonomyTarget(context, spec, row));
}

/** The categories from the top level down to `id` (the tree's breadcrumb); empty when foreign. */
export async function categoryTrail(context: KindContext, id: number): Promise<ResolvedTarget[]> {
    const spec = TAXONOMIES.category;
    const trail: ResolvedTarget[] = [];
    let current: number | null = id;
    const seen = new Set<number>();
    while (current !== null && !seen.has(current) && trail.length < 8) {
        seen.add(current);
        const row = (await taxonomyQuery(context, spec).where("e.id", current).first()) as TaxonomyRow | null;
        if (!row) break;
        trail.unshift(taxonomyTarget(context, spec, row));
        current = row.parent_id === null || row.parent_id === undefined ? null : Number(row.parent_id);
    }
    return trail;
}

interface ProductRow {
    id: number | string;
    name: string | null;
    slug: string | null;
    fa_name: string | null;
    fa_slug: string | null;
    sku: string | null;
    status: string;
    deleted_at: unknown;
    category_name: string | null;
    image_url: string | null;
    image_attributes: unknown;
}

function productQuery(context: KindContext) {
    return context.trx
        .from("products as p")
        .leftJoin("product_translations as t", (join) => join.on("t.product_id", "p.id").andOnVal("t.locale", context.locale))
        .leftJoin("product_translations as f", (join) => join.on("f.product_id", "p.id").andOnVal("f.locale", "fa"))
        .where("p.tenant_id", context.tenantId)
        .select("p.id", "p.sku", "p.status", "p.deleted_at", "t.name", "t.slug", "f.name as fa_name", "f.slug as fa_slug")
        .select(
            context.trx.raw(
                `(select ct.name from product_category_links l
                   join product_category_translations ct on ct.category_id = l.category_id and ct.locale = ?
                  where l.product_id = p.id order by l.category_id limit 1) as category_name`,
                [context.locale],
            ),
            context.trx.raw(
                `(select m.url from product_images pi join media m on m.id = pi.media_id
                  where pi.product_id = p.id order by pi.position, pi.id limit 1) as image_url`,
            ),
            context.trx.raw(
                `(select m.attributes from product_images pi join media m on m.id = pi.media_id
                  where pi.product_id = p.id order by pi.position, pi.id limit 1) as image_attributes`,
            ),
        );
}

function productTarget(context: KindContext, row: ProductRow): ResolvedTarget {
    const id = Number(row.id);
    return entityTarget(context, "product", {
        id,
        label: row.name || row.fa_name || row.sku || `#${id}`,
        slug: row.slug || row.fa_slug || String(id),
        published: row.status === "publish" && !row.deleted_at,
        secondary: row.category_name,
        thumbnail: thumbnailOf(row.image_url, row.image_attributes),
    });
}

const productKind: ServerLinkKind = {
    kind: "product",
    async search(context, tokens, limit) {
        const match = tokenClauses("s.name || ' ' || s.slug", tokens);
        const rank = prefixRank("t.name", tokens);
        const sku = tokens.join(" ");
        const rows = (await productQuery(context)
            .whereNull("p.deleted_at")
            .where((where) =>
                where
                    .whereExists((sub) =>
                        sub
                            .from("product_translations as s")
                            .whereColumn("s.product_id", "p.id")
                            .whereRaw(match.sql, match.bindings),
                    )
                    .orWhereRaw("lower(p.sku) = ?", [sku]),
            )
            .orderByRaw(rank.sql, rank.bindings)
            .orderByRaw("case when p.status = 'publish' then 0 else 1 end")
            .orderBy("p.featured", "desc")
            .orderBy("p.id", "desc")
            .limit(limit)) as ProductRow[];
        return rows.map((row) => productTarget(context, row));
    },
    async suggest(context, limit) {
        const rows = (await productQuery(context)
            .whereNull("p.deleted_at")
            .where("p.status", "publish")
            .orderBy("p.featured", "desc")
            .orderBy("p.id", "desc")
            .limit(limit)) as ProductRow[];
        return rows.map((row) => productTarget(context, row));
    },
    async resolve(context, ids) {
        const rows = (await productQuery(context).whereIn("p.id", ids)) as ProductRow[];
        return new Map(rows.map((row) => [Number(row.id), productTarget(context, row)]));
    },
    async lookup(context, slug) {
        const row = (await context.trx
            .from("product_translations")
            .where("tenant_id", context.tenantId)
            .where("slug", slug)
            .orderByRaw("case when locale = ? then 0 else 1 end", [context.locale])
            .select("product_id")
            .first()) as { product_id: number | string } | null;
        return row ? Number(row.product_id) : null;
    },
};

interface CollectionRow {
    id: number | string;
    slug: string;
    is_public: boolean;
    title: string | null;
    fa_title: string | null;
    image_url: string | null;
    image_attributes: unknown;
}

function collectionQuery(context: KindContext) {
    return context.trx
        .from("collections as c")
        .leftJoin("collection_translations as t", (join) =>
            join.on("t.collection_id", "c.id").andOnVal("t.locale", context.locale),
        )
        .leftJoin("collection_translations as f", (join) => join.on("f.collection_id", "c.id").andOnVal("f.locale", "fa"))
        .leftJoin("media as m", (join) => join.on("m.id", "c.image_media_id").andOn("m.tenant_id", "c.tenant_id"))
        .where("c.tenant_id", context.tenantId)
        .select(
            "c.id",
            "c.slug",
            "c.is_public",
            "t.title",
            "f.title as fa_title",
            "m.url as image_url",
            "m.attributes as image_attributes",
        );
}

function collectionTarget(context: KindContext, row: CollectionRow): ResolvedTarget {
    const id = Number(row.id);
    return entityTarget(context, "collection", {
        id,
        label: row.title || row.fa_title || row.slug,
        slug: row.slug,
        published: Boolean(row.is_public),
        thumbnail: thumbnailOf(row.image_url, row.image_attributes),
    });
}

const collectionKind: ServerLinkKind = {
    kind: "collection",
    async search(context, tokens, limit) {
        const match = tokenClauses("s.title || ' ' || c.slug", tokens);
        const rows = (await collectionQuery(context)
            .whereExists((sub) =>
                sub
                    .from("collection_translations as s")
                    .whereColumn("s.collection_id", "c.id")
                    .whereRaw(match.sql, match.bindings),
            )
            .orderBy("c.is_public", "desc")
            .orderBy("c.position", "asc")
            .limit(limit)) as CollectionRow[];
        return rows.map((row) => collectionTarget(context, row));
    },
    async suggest(context, limit) {
        const rows = (await collectionQuery(context)
            .where("c.is_public", true)
            .orderBy("c.position", "asc")
            .limit(limit)) as CollectionRow[];
        return rows.map((row) => collectionTarget(context, row));
    },
    async resolve(context, ids) {
        const rows = (await collectionQuery(context).whereIn("c.id", ids)) as CollectionRow[];
        return new Map(rows.map((row) => [Number(row.id), collectionTarget(context, row)]));
    },
    async lookup(context, slug) {
        const row = (await context.trx
            .from("collections")
            .where("tenant_id", context.tenantId)
            .where("slug", slug)
            .select("id")
            .first()) as { id: number | string } | null;
        return row ? Number(row.id) : null;
    },
};

/* -------------------------------------------------------------------------------------------------
 * Merchant content pages (`shop_pages`)
 * -----------------------------------------------------------------------------------------------*/

interface ShopPageRow {
    id: number | string;
    slug: string;
    visible: boolean;
    published_version_id: number | string | null;
    deleted_at: string | Date | null;
    title: string | null;
    fa_title: string | null;
}

function shopPageQuery(context: KindContext) {
    return context.trx
        .from("shop_pages as p")
        .leftJoin("shop_page_translations as t", (join) => join.on("t.page_id", "p.id").andOnVal("t.locale", context.locale))
        .leftJoin("shop_page_translations as f", (join) => join.on("f.page_id", "p.id").andOnVal("f.locale", "fa"))
        .where("p.tenant_id", context.tenantId)
        .select("p.id", "p.slug", "p.visible", "p.published_version_id", "p.deleted_at", "t.title", "f.title as fa_title");
}

/**
 * A page target. `published` is true only for a live page (visible, published once, not trashed):
 * a link to a hidden, never-published or trashed page saves with a `link_unpublished` warning and
 * renders as plain text, never as a link to a 404.
 */
function shopPageTarget(context: KindContext, row: ShopPageRow): ResolvedTarget {
    return entityTarget(context, "shop_page", {
        id: Number(row.id),
        label: row.title || row.fa_title || row.slug,
        slug: row.slug,
        published: Boolean(row.visible) && row.published_version_id !== null && row.deleted_at === null,
    });
}

const shopPageKind: ServerLinkKind = {
    kind: "shop_page",
    async search(context, tokens, limit) {
        const match = tokenClauses("s.title || ' ' || p.slug", tokens);
        const rows = (await shopPageQuery(context)
            .whereNull("p.deleted_at")
            .whereExists((sub) =>
                sub.from("shop_page_translations as s").whereColumn("s.page_id", "p.id").whereRaw(match.sql, match.bindings),
            )
            .orderBy("p.updated_at", "desc")
            .limit(limit)) as ShopPageRow[];
        return rows.map((row) => shopPageTarget(context, row));
    },
    async suggest(context, limit) {
        const rows = (await shopPageQuery(context)
            .whereNull("p.deleted_at")
            .orderBy("p.updated_at", "desc")
            .limit(limit)) as ShopPageRow[];
        return rows.map((row) => shopPageTarget(context, row));
    },
    /** Trashed pages resolve too (as unpublished), so a save that links one never fails. */
    async resolve(context, ids) {
        const rows = (await shopPageQuery(context).whereIn("p.id", ids)) as ShopPageRow[];
        return new Map(rows.map((row) => [Number(row.id), shopPageTarget(context, row)]));
    },
    /** A current or old slug → the page id. */
    async lookup(context, slug) {
        const row = (await context.trx
            .from("shop_page_slugs")
            .where("tenant_id", context.tenantId)
            .where("slug", slug)
            .select("page_id")
            .first()) as { page_id: number | string } | null;
        return row ? Number(row.page_id) : null;
    },
};

/* -------------------------------------------------------------------------------------------------
 * Blog posts (`shop_posts`)
 * -----------------------------------------------------------------------------------------------*/

interface PostRow {
    id: number | string;
    slug: string;
    visible: boolean;
    published_version_id: number | string | null;
    deleted_at: string | Date | null;
    live_title: string | null;
    live_fa_title: string | null;
    title: string | null;
    fa_title: string | null;
}

/**
 * Posts with the title shoppers see: the live version's (`title_en` in English when it has one,
 * else `title_fa`), the draft title only for a post that was never published.
 */
function postQuery(context: KindContext) {
    const liveTitle = context.locale === "en" ? "v.title_en" : "v.title_fa";
    return context.trx
        .from("shop_posts as p")
        .leftJoin("shop_post_versions as v", (join) =>
            join.on("v.id", "p.published_version_id").andOn("v.tenant_id", "p.tenant_id"),
        )
        .leftJoin("shop_post_translations as t", (join) => join.on("t.post_id", "p.id").andOnVal("t.locale", context.locale))
        .leftJoin("shop_post_translations as f", (join) => join.on("f.post_id", "p.id").andOnVal("f.locale", "fa"))
        .where("p.tenant_id", context.tenantId)
        .select(
            "p.id",
            "p.slug",
            "p.visible",
            "p.published_version_id",
            "p.deleted_at",
            `${liveTitle} as live_title`,
            "v.title_fa as live_fa_title",
            "t.title",
            "f.title as fa_title",
        );
}

/**
 * A post target. `published` is true only for a live post (visible, published once, not trashed):
 * a link to a draft, hidden, scheduled-but-never-published or trashed post resolves unpublished and
 * renders as plain text, never as a link to a 404.
 */
function postTarget(context: KindContext, row: PostRow): ResolvedTarget {
    const live = Boolean(row.visible) && row.published_version_id !== null && row.deleted_at === null;
    const label =
        row.published_version_id !== null
            ? row.live_title || row.live_fa_title || row.fa_title || row.slug
            : row.title || row.fa_title || row.slug;
    return entityTarget(context, "post", { id: Number(row.id), label, slug: row.slug, published: live });
}

const postKind: ServerLinkKind = {
    kind: "post",
    async search(context, tokens, limit) {
        const match = tokenClauses("coalesce(s.title, '') || ' ' || p.slug", tokens);
        const live = tokenClauses("coalesce(v.title_fa, '') || ' ' || coalesce(v.title_en, '')", tokens);
        const rows = (await postQuery(context)
            .whereNull("p.deleted_at")
            .where((where) =>
                where
                    .whereExists((sub) =>
                        sub
                            .from("shop_post_translations as s")
                            .whereColumn("s.post_id", "p.id")
                            .whereRaw(match.sql, match.bindings),
                    )
                    .orWhereRaw(live.sql, live.bindings),
            )
            .orderBy("p.updated_at", "desc")
            .limit(limit)) as PostRow[];
        return rows.map((row) => postTarget(context, row));
    },
    async suggest(context, limit) {
        const rows = (await postQuery(context)
            .whereNull("p.deleted_at")
            .orderByRaw("p.published_at desc nulls last")
            .orderBy("p.id", "desc")
            .limit(limit)) as PostRow[];
        return rows.map((row) => postTarget(context, row));
    },
    /** Trashed posts resolve too (as unpublished), so a save that links one never fails. */
    async resolve(context, ids) {
        const rows = (await postQuery(context).whereIn("p.id", ids)) as PostRow[];
        return new Map(rows.map((row) => [Number(row.id), postTarget(context, row)]));
    },
    /** A current or old slug → the post id. */
    async lookup(context, slug) {
        const row = (await context.trx
            .from("shop_post_slugs")
            .where("tenant_id", context.tenantId)
            .where("slug", slug)
            .select("post_id")
            .first()) as { post_id: number | string } | null;
        return row ? Number(row.post_id) : null;
    },
};

/* -------------------------------------------------------------------------------------------------
 * Blog categories (`shop_post_categories`)
 * -----------------------------------------------------------------------------------------------*/

interface PostCategoryRow {
    id: number | string;
    slug: string;
    name: string | null;
    fa_name: string | null;
    parent_name: string | null;
    parent_fa_name: string | null;
}

/** Categories with their name in the request locale, the Persian name and their parent's names (the chip's secondary). */
function postCategoryQuery(context: KindContext) {
    return context.trx
        .from("shop_post_categories as c")
        .leftJoin("shop_post_category_translations as t", (join) =>
            join.on("t.category_id", "c.id").andOnVal("t.locale", context.locale),
        )
        .leftJoin("shop_post_category_translations as f", (join) => join.on("f.category_id", "c.id").andOnVal("f.locale", "fa"))
        .leftJoin("shop_post_categories as p", (join) => join.on("p.id", "c.parent_id").andOn("p.tenant_id", "c.tenant_id"))
        .leftJoin("shop_post_category_translations as pt", (join) =>
            join.on("pt.category_id", "p.id").andOnVal("pt.locale", context.locale),
        )
        .leftJoin("shop_post_category_translations as pf", (join) =>
            join.on("pf.category_id", "p.id").andOnVal("pf.locale", "fa"),
        )
        .where("c.tenant_id", context.tenantId)
        .select("c.id", "c.slug", "t.name", "f.name as fa_name", "pt.name as parent_name", "pf.name as parent_fa_name");
}

/**
 * A blog category target. Every category has an archive page (an empty one shows the blog's empty
 * state), so a category that still exists is always `published`; a deleted one is simply not found.
 */
function postCategoryTarget(context: KindContext, row: PostCategoryRow): ResolvedTarget {
    return entityTarget(context, "post_category", {
        id: Number(row.id),
        label: row.name || row.fa_name || row.slug,
        slug: row.slug,
        published: true,
        secondary: row.parent_name || row.parent_fa_name || null,
    });
}

const postCategoryKind: ServerLinkKind = {
    kind: "post_category",
    async search(context, tokens, limit) {
        const match = tokenClauses("s.name || ' ' || c.slug", tokens);
        const rows = (await postCategoryQuery(context)
            .whereExists((sub) =>
                sub
                    .from("shop_post_category_translations as s")
                    .whereColumn("s.category_id", "c.id")
                    .whereRaw(match.sql, match.bindings),
            )
            .orderByRaw("c.parent_id is not null")
            .orderBy("c.position", "asc")
            .orderBy("c.id", "asc")
            .limit(limit)) as PostCategoryRow[];
        return rows.map((row) => postCategoryTarget(context, row));
    },
    /** Top-level categories first, in the merchant's order. */
    async suggest(context, limit) {
        const rows = (await postCategoryQuery(context)
            .orderByRaw("c.parent_id is not null")
            .orderBy("c.position", "asc")
            .orderBy("c.id", "asc")
            .limit(limit)) as PostCategoryRow[];
        return rows.map((row) => postCategoryTarget(context, row));
    },
    async resolve(context, ids) {
        const rows = (await postCategoryQuery(context).whereIn("c.id", ids)) as PostCategoryRow[];
        return new Map(rows.map((row) => [Number(row.id), postCategoryTarget(context, row)]));
    },
    /** A current or old slug → the category id. */
    async lookup(context, slug) {
        const row = (await context.trx
            .from("shop_post_category_slugs")
            .where("tenant_id", context.tenantId)
            .where("slug", slug)
            .select("category_id")
            .first()) as { category_id: number | string } | null;
        return row ? Number(row.category_id) : null;
    },
};

/** The shop pages worth linking to, in the order the picker suggests them. */
const SUGGESTED_PAGES: PageKey[] = [
    "home",
    "products",
    "categories",
    "brands",
    "search",
    "cart",
    "account",
    "orders",
    "wishlist",
    "login",
    "blog",
];

function staticTarget(context: KindContext, value: LinkValue, label: string): ResolvedTarget {
    const path = resolveHref(value, { template: context.template, entities: {} });
    return {
        entity: null,
        target: {
            key: linkKey(value),
            kind: value.kind,
            link: value,
            label,
            secondary: path,
            path,
            thumbnail: null,
            published: true,
        },
    };
}

/** A page's name in `locale` (from the API's catalog: `messages.links.pages.<key>`). */
function pageLabel(key: PageKey | "deals", locale: string): string {
    const path = key === "deals" ? "messages.links.deals" : `messages.links.pages.${key}`;
    return i18nManager.locale(locale).t(path, {}, key);
}

function pageMatches(key: PageKey | "deals", tokens: string[]): boolean {
    const names = ["fa", "en"].map((locale) => pageLabel(key, locale)).join(" ");
    const folded = foldSearchText(names);
    return tokens.every((token) => folded.includes(token));
}

/** The brands page exists on templates that serve `/brands`; elsewhere it would just be `/products`. */
function servesPage(context: KindContext, key: PageKey): boolean {
    if (key === "brands") return profileFor(context.template).pages.brands === "/brands";
    return (PAGE_KEYS as readonly string[]).includes(key);
}

const pageKind: ServerLinkKind = {
    kind: "page",
    async search(context, tokens) {
        return SUGGESTED_PAGES.filter((key) => servesPage(context, key) && pageMatches(key, tokens)).map((key) =>
            staticTarget(context, link("page", { key }), pageLabel(key, context.locale)),
        );
    },
    async suggest(context, limit) {
        return SUGGESTED_PAGES.filter((key) => servesPage(context, key))
            .slice(0, limit)
            .map((key) => staticTarget(context, link("page", { key }), pageLabel(key, context.locale)));
    },
};

const dealsKind: ServerLinkKind = {
    kind: "deals",
    async search(context, tokens) {
        return pageMatches("deals", tokens) ? [staticTarget(context, link("deals", {}), pageLabel("deals", context.locale))] : [];
    },
    async suggest(context) {
        return [staticTarget(context, link("deals", {}), pageLabel("deals", context.locale))];
    },
};

/**
 * The server registry. `search`, `url` and `path` links are built in the browser (typed or pasted),
 * so they have no server entry. Adding a kind: add it to `@raayti/links` (model + registry) and an
 * entry here (see `packages/links/AGENTS.md`).
 */
export const SERVER_LINK_KINDS: Partial<Record<LinkKind, ServerLinkKind>> = {
    category: taxonomyKind(TAXONOMIES.category),
    collection: collectionKind,
    brand: taxonomyKind(TAXONOMIES.brand),
    tag: taxonomyKind(TAXONOMIES.tag),
    product: productKind,
    deals: dealsKind,
    page: pageKind,
    shop_page: shopPageKind,
    post: postKind,
    post_category: postCategoryKind,
};

/** Suggestion budget per kind when nothing is typed and no filter is set. */
export const SUGGEST_LIMITS: Partial<Record<LinkKind, number>> = {
    page: 4,
    deals: 1,
    category: 8,
    collection: 4,
    brand: 6,
    shop_page: 8,
    post: 6,
    post_category: 4,
};
