import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { mapConcurrent } from "#services/dev_demo_catalog/fetcher";
import { cleanUserText, fakePersianName, fakeReviewerEmail } from "#services/dev_demo_shop/anonymize";
import type { CrawledProduct, CrawlResult } from "#services/dev_demo_shop/crawler";
import {
    buildDescriptionHtml,
    demoPrices,
    demoStock,
    neutralizeSource,
    paragraphs,
    planDemoVotes,
    titleCaseFromCode,
} from "#services/dev_demo_shop/importer_helpers";
import { DEMO_SHOP_PASSWORD, type DemoShopPreset } from "#services/dev_demo_shop/shops";
import type { SourceFacet, SourceVariant, VariantTheme } from "#services/dev_demo_shop/types";
import type { VariantSpec } from "#transformers/media_settings_transformer";

/**
 * LOCAL-DEV ONLY. Import phase of `dev:demo-shop`: turns a crawl into a shop.
 *
 * Order: tenant + shop profile → (optional) old bulk catalog removed → taxonomy (categories, brands
 * with logos, attributes + terms incl. colour swatches and filter facets, tags) in one transaction →
 * products, a few in parallel, **one transaction per product** (a crash leaves whole products only;
 * a re-run skips every product whose SKU already exists, so the import resumes) → related /
 * cross-sell links → demo orders through the bulk generator.
 *
 * Every imported row is recognisable: products carry `sku = DK-<source id>` and
 * `attributes.dev_demo_shop`, media carry `attributes.dev_demo_shop`, taxonomy slugs are `dk-…`.
 */

export interface ImportOptions {
    preset: DemoShopPreset;
    crawl: CrawlResult;
    refresh: boolean;
    replaceCatalog: boolean;
    orders: number;
    gallery: number;
    log: (message: string) => void;
    /** Products imported in parallel (default 3). */
    productConcurrency?: number;
}

export interface ImportSummary {
    tenantId: number;
    productsImported: number;
    productsSkipped: number;
    productsFailed: number;
    variations: number;
    images: number;
    reviews: number;
    categories: number;
    brands: number;
    tags: number;
    attributes: number;
    customAttributeRows: number;
    relatedLinks: number;
    orders: number;
    /** Vote rows created from the source's like / dislike tallies (see `seedReviewVotes`). */
    reviewVotes: number;
    removedBulkProducts: number;
}

/** Reviews imported per product. */
export const MAX_REVIEWS_PER_PRODUCT = 20;

/**
 * Which reviews a product gets: up to half detailed ones first (pros / cons / a headline, most-liked
 * first), then the newest of the rest, topped up with the remaining detailed ones.
 */
export function pickReviews<
    T extends { pros: string[]; cons: string[]; title: string | null; likes: number; createdAt: Date | null },
>(reviews: T[], max = MAX_REVIEWS_PER_PRODUCT): T[] {
    const detailed = (r: T) => r.pros.length > 0 || r.cons.length > 0 || r.title !== null;
    const rich = reviews.filter(detailed).sort((a, b) => b.likes - a.likes);
    const rest = reviews
        .filter((r) => !detailed(r))
        .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
    const half = Math.ceil(max / 2);
    return [...rich.slice(0, half), ...rest, ...rich.slice(half)].slice(0, max);
}

/** SKU prefix per source; the order generator places orders against it. */
export function skuPrefix(source: string): string {
    return source === "digistyle" ? "DS-" : "DK-";
}

/** Longest description stored (the admin editor validates `description` at 20,000 chars). */
const MAX_DESCRIPTION = 19_000;
/** Longest spec value stored (the admin editor validates custom-attribute values at 1,000 chars). */
const MAX_SPEC_VALUE = 1_000;
/** Spec rows per product (the editor accepts 200 custom attributes). */
const MAX_SPEC_ROWS = 150;
/** Facet attributes created for storefront filters (the storefront shows four attributes; colour is one). */
const MAX_FACET_ATTRIBUTES = 3;
/** A facet becomes a filter only if at least this share of products carry one of its values. */
const MIN_FACET_COVERAGE = 0.08;

export async function importShop(options: ImportOptions): Promise<ImportSummary> {
    const { preset, crawl, log } = options;
    const tenantId = await ensureTenant(preset);
    await ensureShopProfile(tenantId, preset);
    log(`tenant #${tenantId} (${preset.slug}) ready`);

    const summary: ImportSummary = {
        tenantId,
        productsImported: 0,
        productsSkipped: 0,
        productsFailed: 0,
        variations: 0,
        images: 0,
        reviews: 0,
        categories: 0,
        brands: 0,
        tags: 0,
        attributes: 0,
        customAttributeRows: 0,
        relatedLinks: 0,
        orders: 0,
        reviewVotes: 0,
        removedBulkProducts: 0,
    };

    if (options.replaceCatalog) {
        summary.removedBulkProducts = await removeBulkCatalog(tenantId);
        log(
            `removed the old bulk demo catalog: ${summary.removedBulkProducts} products (with their orders, reviews, media and taxonomy)`,
        );
    }

    const { forEachTenant } = await import("#services/tenant_runner");
    const prefix = skuPrefix(preset.source);
    let taxonomy!: Taxonomy;
    await forEachTenant(async () => {
        taxonomy = await buildTaxonomy(preset, crawl);
    }, tenantId);
    summary.categories = taxonomy.categoryIds.size;
    summary.brands = taxonomy.brandIds.size;
    summary.tags = taxonomy.tagIds.size;
    summary.attributes = taxonomy.attributeCount;
    log(
        `taxonomy: ${summary.categories} categories, ${summary.brands} brands, ${summary.attributes} attributes, ${summary.tags} tags`,
    );

    const media = await mediaConfig(tenantId);
    let processed = 0;
    await mapConcurrent(crawl.products, options.productConcurrency ?? 3, async (item) => {
        /** One product per transaction: a failure rolls back that product only and the run goes on. */
        try {
            await forEachTenant(async () => {
                const result = await importProduct(item, taxonomy, media, prefix, options);
                if (result === null) summary.productsSkipped += 1;
                else {
                    summary.productsImported += 1;
                    summary.variations += result.variations;
                    summary.images += result.images;
                    summary.reviews += result.reviews;
                    summary.customAttributeRows += result.specRows;
                }
            }, tenantId);
        } catch (error) {
            summary.productsFailed += 1;
            log(
                `failed ${item.product.source}:${item.product.id} (${item.product.titleFa.slice(0, 50)}): ${(error as Error).message.slice(0, 300)}`,
            );
        }
        processed += 1;
        if (processed % 25 === 0 || processed === crawl.products.length) {
            log(
                `import ${processed}/${crawl.products.length} · ${summary.productsImported} new, ${summary.productsSkipped} already there`,
            );
        }
    });

    await forEachTenant(async () => {
        summary.relatedLinks = await linkRelated(prefix);
    }, tenantId);

    if (options.orders > 0) summary.orders = await seedOrders(tenantId, prefix, options.orders, log);
    summary.reviewVotes = await seedReviewVotes(tenantId, crawl, log);

    const { CacheInvalidation } = await import("#services/cache_invalidation");
    await CacheInvalidation.taxonomyChanged(tenantId);
    const ids = (await db
        .connection("postgres_admin")
        .from("products")
        .where("tenant_id", tenantId)
        .whereILike("sku", `${prefix}%`)
        .select("id")) as Array<{ id: number }>;
    if (ids.length > 0)
        await CacheInvalidation.productsChanged(
            tenantId,
            ids.map((row) => Number(row.id)),
        );
    return summary;
}

/* ------------------------------------------------------------------------------------------------
 * Tenant + shop profile
 * --------------------------------------------------------------------------------------------- */

/** Reuse the tenant by slug, or provision it (owner admin, Persian default, IRR) when the preset allows. */
/** The shop's tenant id by slug, or `null` — never provisions (for steps that need an existing shop). */
export async function existingTenantId(slug: string): Promise<number | null> {
    const row = await db
        .connection("postgres_admin")
        .from("tenants")
        .where("slug", slug)
        .whereNull("deleted_at")
        .select("id")
        .first();
    return row ? Number(row.id) : null;
}

export async function ensureTenant(preset: DemoShopPreset): Promise<number> {
    const admin = db.connection("postgres_admin");
    const existing = await admin.from("tenants").where("slug", preset.slug).whereNull("deleted_at").select("id").first();
    if (existing) {
        if (preset.provision) await joinDevTeamAccount(Number(existing.id));
        return Number(existing.id);
    }
    if (!preset.provision) throw new Error(`Tenant "${preset.slug}" does not exist — seed the dev tenants first (just seed).`);
    const { TenantProvisioningService } = await import("#services/tenant_provisioning_service");
    const result = await new TenantProvisioningService().provision({
        slug: preset.slug,
        name: preset.name.en,
        /** Demo shops carry big catalogs: on Starter they read as over-limit (unhealthy). */
        planKey: "scale",
        currencyCode: "IRR",
        ownerEmail: preset.ownerEmail,
        /** Staging generates its own (`DEMO_SHOP_OWNER_PASSWORD`): the shared dev password is public. */
        ownerPassword: process.env.DEMO_SHOP_OWNER_PASSWORD || DEMO_SHOP_PASSWORD,
        ownerResolution: "seed",
        primaryLocale: "fa",
        /** Demo shops show the full marketplace template; the starter stays one click away. */
        templateKey: "bazaar",
        branding: { name: preset.name.fa, tagline: preset.tagline.fa, palette: preset.palette },
    });
    await joinDevTeamAccount(result.id);
    return result.id;
}

/**
 * Local dev only: the shared `team@raayti.dev` sign-in joins a shop this command just created, as
 * owner, so one sign-in opens every demo shop (the dev seeder keeps it on later spins). Never on
 * staging or production: that account's password is the public dev one.
 */
async function joinDevTeamAccount(tenantId: number): Promise<void> {
    const app = (await import("@adonisjs/core/services/app")).default;
    if (app.inProduction || process.env.RAAYTI_ENV === "staging") return;
    const { AccountService } = await import("#services/accounts/account_service");
    const { TEAM_EMAIL, TEAM_PHONE } = await import("#database/seed_modules/dev/demo_tenants_seeder");
    const account = await AccountService.upsertForSeed({ email: TEAM_EMAIL, phone: TEAM_PHONE, password: DEMO_SHOP_PASSWORD });
    const now = new Date();
    const admin = db.connection("postgres_admin");
    const member = await admin.from("users").where({ tenant_id: tenantId, account_id: account.accountId }).select("id").first();
    if (member) return;
    await admin.table("users").insert({
        tenant_id: tenantId,
        account_id: account.accountId,
        role: "owner",
        locale: "fa",
        created_at: now,
        updated_at: now,
    });
}

/**
 * Upsert the shop's identity: branding (fa name, tagline, palette — the storefront renders a
 * monogram logo from name + accent), general shop name, the about text (stored for the coming
 * "about" page), and — in a spin — checkout return URLs on the shop's own `<slug>.web.…` host,
 * derived from a sibling tenant that already has them.
 */
export async function ensureShopProfile(tenantId: number, preset: DemoShopPreset): Promise<void> {
    const { brandingSettingRows } = await import("#services/storefront_branding_service");
    const admin = db.connection("postgres_admin");
    const rows: Array<{ group_key: string; key: string; value: unknown; type: string }> = [
        ...brandingSettingRows({ name: preset.name.fa, tagline: preset.tagline.fa, palette: preset.palette }, preset.name.fa).map(
            (row) => ({ group_key: "branding", ...row }),
        ),
        { group_key: "general", key: "shop_name", value: preset.name.fa, type: "string" },
        { group_key: "general", key: "about_fa", value: preset.about.fa, type: "string" },
        { group_key: "general", key: "about_en", value: preset.about.en, type: "string" },
    ];
    const sibling = (await admin
        .from("settings as s")
        .join("tenants as t", "t.id", "s.tenant_id")
        .where("s.group_key", "general")
        .where("s.key", "checkout_return_url_success")
        .whereNot("s.tenant_id", tenantId)
        .select("t.slug", "s.value")
        .first()) as { slug: string; value: unknown } | undefined;
    const siblingUrl = typeof sibling?.value === "string" ? sibling.value : null;
    if (sibling && siblingUrl && siblingUrl.includes(`//${sibling.slug}.web.`)) {
        const base = siblingUrl.replace(`//${sibling.slug}.web.`, `//${preset.slug}.web.`);
        rows.push(
            { group_key: "general", key: "checkout_return_url_success", value: base, type: "string" },
            {
                group_key: "general",
                key: "checkout_return_url_failed",
                value: base.replace(/success(\/?)$/, "failed$1"),
                type: "string",
            },
        );
    }
    const now = new Date();
    await admin.transaction(async (trx) => {
        await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
        for (const row of rows) {
            await trx
                .table("settings")
                .insert({ tenant_id: tenantId, ...row, value: JSON.stringify(row.value), created_at: now, updated_at: now })
                .onConflict(["tenant_id", "group_key", "key"])
                .merge(["value", "type", "updated_at"]);
        }
        /** The dev-only mock PSP, enabled so the demo checkout can be paid end to end. */
        await trx
            .table("payment_gateways")
            .insert({
                tenant_id: tenantId,
                code: "mock",
                enabled: true,
                ordering: 0,
                settings: {},
                supports: { refunds: true },
                attributes: { implementation_status: "live" },
                created_at: now,
                updated_at: now,
            })
            .onConflict(["tenant_id", "code"])
            .merge(["enabled", "updated_at"]);
    });
    const { default: cache } = await import("@adonisjs/cache/services/main");
    const { CacheTags } = await import("#services/cache_keys");
    await cache.deleteByTag({ tags: [CacheTags.tenants] }).catch(() => undefined);
}

/* ------------------------------------------------------------------------------------------------
 * Removing the old bulk catalog (aurora, mehr, kasra start with the generic BULK-* catalog)
 * --------------------------------------------------------------------------------------------- */

/**
 * Delete the tenant's `BULK-*` products and everything hanging off them — the orders that contain
 * them (all child rows), their reviews, the bulk taxonomy (`bk-*` categories, unused brands / tags /
 * attribute terms) and the now-unreferenced demo media (rows + bucket objects). Customers, users and
 * admin logins stay. Runs in one RLS-scoped transaction.
 */
export async function removeBulkCatalog(tenantId: number): Promise<number> {
    const { forEachTenant } = await import("#services/tenant_runner");
    const { currentTrx } = await import("#services/tenant_context");
    const { deleteMediaObjects } = await import("#services/media_storage");
    let removed = 0;
    const orphanMedia: Array<{ url: string; attributes: unknown }> = [];
    await forEachTenant(async () => {
        const trx = currentTrx();
        const productIds = ((await trx.from("products").whereILike("sku", "BULK-%").select("id")) as Array<{ id: number }>).map(
            (r) => Number(r.id),
        );
        removed = productIds.length;
        const ids = productIds.length > 0 ? productIds : [-1];
        const orderIds = (
            (await trx.from("order_line_items").whereIn("product_id", ids).distinct("order_id")) as Array<{ order_id: number }>
        ).map((r) => Number(r.order_id));
        await deleteOrders(trx, orderIds);
        await deleteProducts(trx, productIds);

        const bulkCategoryIds = (
            (await trx
                .from("product_category_translations")
                .where("locale", "en")
                .whereILike("slug", "bk-%")
                .select("category_id")) as Array<{
                category_id: number;
            }>
        ).map((r) => Number(r.category_id));
        if (bulkCategoryIds.length > 0) {
            await trx.from("product_category_links").whereIn("category_id", bulkCategoryIds).delete();
            await trx.from("product_category_translations").whereIn("category_id", bulkCategoryIds).delete();
            await trx.from("product_categories").whereIn("parent_id", bulkCategoryIds).update({ parent_id: null });
            await trx.from("product_categories").whereIn("id", bulkCategoryIds).delete();
        }
        await trx.rawQuery(
            `DELETE FROM product_brand_translations WHERE brand_id IN (SELECT b.id FROM product_brands b WHERE NOT EXISTS (SELECT 1 FROM product_brand_links l WHERE l.brand_id = b.id) AND NOT (jsonb_exists(b.attributes, 'dev_demo_shop')))`,
        );
        await trx.rawQuery(
            `DELETE FROM product_brands b WHERE NOT EXISTS (SELECT 1 FROM product_brand_links l WHERE l.brand_id = b.id) AND NOT (jsonb_exists(b.attributes, 'dev_demo_shop')) AND NOT EXISTS (SELECT 1 FROM product_brand_translations t WHERE t.brand_id = b.id)`,
        );
        await trx.rawQuery(
            `DELETE FROM product_tag_translations WHERE tag_id IN (SELECT g.id FROM product_tags g WHERE NOT EXISTS (SELECT 1 FROM product_tag_links l WHERE l.tag_id = g.id) AND NOT (jsonb_exists(g.attributes, 'dev_demo_shop')))`,
        );
        await trx.rawQuery(
            `DELETE FROM product_tags g WHERE NOT EXISTS (SELECT 1 FROM product_tag_links l WHERE l.tag_id = g.id) AND NOT (jsonb_exists(g.attributes, 'dev_demo_shop')) AND NOT EXISTS (SELECT 1 FROM product_tag_translations t WHERE t.tag_id = g.id)`,
        );
        /**
         * Attribute terms no product or variation of this shop uses any more (the bulk taxonomy's),
         * then attributes left without terms. Each delete runs in its own savepoint: older bulk seeds
         * could link another tenant's rows to these terms (invisible under RLS), and such a term is
         * simply kept rather than failing the whole cleanup.
         */
        const unusedTerms = (await trx
            .from("product_attribute_terms as t")
            .whereNotExists((q) => q.from("product_attribute_link_terms as lt").whereRaw("lt.term_id = t.id"))
            .whereNotExists((q) => q.from("product_variation_attributes as va").whereRaw("va.term_id = t.id"))
            .whereRaw("NOT jsonb_exists(t.attributes, 'dev_demo_shop')")
            .select("t.id")) as Array<{ id: number }>;
        for (const { id } of unusedTerms) {
            await trx
                .transaction(async (savepoint) => {
                    await savepoint.from("product_attribute_term_translations").where("term_id", id).delete();
                    await savepoint.from("product_attribute_terms").where("id", id).delete();
                })
                .catch(() => undefined);
        }
        const emptyAttributes = (await trx
            .from("product_attributes as a")
            .whereNotExists((q) => q.from("product_attribute_terms as t").whereRaw("t.attribute_id = a.id"))
            .whereNotExists((q) => q.from("product_attribute_links as l").whereRaw("l.attribute_id = a.id"))
            .select("a.id")) as Array<{ id: number }>;
        for (const { id } of emptyAttributes) {
            await trx
                .transaction(async (savepoint) => {
                    await savepoint.from("product_attribute_translations").where("attribute_id", id).delete();
                    await savepoint.from("product_attributes").where("id", id).delete();
                })
                .catch(() => undefined);
        }
        /** Old demo photos: the bulk seed pool ("Raayti mock N") and `dev:demo-catalog-images` photos, once unreferenced. */
        const rows = (await trx
            .from("media as m")
            .where((q) => q.whereILike("m.alt", "Raayti mock %").orWhereRaw("jsonb_exists(m.attributes, 'dev_demo')"))
            .whereNotExists((q) => q.from("product_images as i").whereRaw("i.media_id = m.id"))
            .whereNotExists((q) => q.from("product_variations as v").whereRaw("v.image_media_id = m.id"))
            .whereNotExists((q) => q.from("product_categories as c").whereRaw("c.image_media_id = m.id"))
            .whereNotExists((q) => q.from("product_brands as b").whereRaw("b.image_media_id = m.id"))
            .select("m.id", "m.url", "m.attributes")) as Array<{ id: number; url: string; attributes: unknown }>;
        if (rows.length > 0) {
            await trx
                .from("media")
                .whereIn(
                    "id",
                    rows.map((r) => r.id),
                )
                .delete();
            orphanMedia.push(...rows);
        }
    }, tenantId);
    for (const row of orphanMedia) await deleteMediaObjects(row);
    return removed;
}

async function deleteOrders(trx: TransactionClientContract, orderIds: number[]): Promise<void> {
    if (orderIds.length === 0) return;
    for (let i = 0; i < orderIds.length; i += 500) {
        const ids = orderIds.slice(i, i + 500);
        const lineIds = trx.from("order_line_items").whereIn("order_id", ids).select("id");
        const refundIds = trx.from("order_refunds").whereIn("order_id", ids).select("id");
        /**
         * A paid sales document pins its order (its lifecycle CHECK needs `order_id`), so the
         * documents go first; their lines and events cascade.
         */
        await trx.from("sales_invoices").whereIn("order_id", ids).delete();
        await trx.from("order_line_item_taxes").whereIn("line_item_id", lineIds).delete();
        await trx.from("order_refund_line_items").whereIn("refund_id", refundIds).delete();
        await trx.from("order_refund_line_items").whereIn("order_line_item_id", lineIds).delete();
        await trx.from("order_refunds").whereIn("order_id", ids).delete();
        await trx
            .from("order_address_iran_extensions")
            .whereIn("order_address_id", trx.from("order_addresses").whereIn("order_id", ids).select("id"))
            .delete();
        for (const table of [
            "order_line_items",
            "order_tax_lines",
            "order_shipping_lines",
            "order_fee_lines",
            "order_coupon_lines",
            "order_status_history",
            "order_notes",
            "order_meta",
            "order_documents",
            "order_addresses",
            "processed_webhook_events",
            "payment_attempts",
            "payment_links",
            "coupon_redemptions",
            "customer_downloads",
        ]) {
            await trx.from(table).whereIn("order_id", ids).delete();
        }
        // oxlint-disable-next-line raayti/orders-listed-scope -- dev demo data, by the ids it made itself
        await trx.from("orders").whereIn("id", ids).delete();
    }
}

/**
 * Hard-delete products and every per-product row (FK-safe order). Orders that contain one of them
 * go too — a demo order must never point at a product that no longer exists.
 */
async function deleteProducts(trx: TransactionClientContract, productIds: number[]): Promise<void> {
    for (let i = 0; i < productIds.length; i += 500) {
        const ids = productIds.slice(i, i + 500);
        const orderIds = (
            (await trx.from("order_line_items").whereIn("product_id", ids).distinct("order_id")) as Array<{ order_id: number }>
        ).map((r) => Number(r.order_id));
        await deleteOrders(trx, orderIds);
        await trx.from("products").whereIn("id", ids).update({ default_variation_id: null });
        await trx.from("product_import_changes").whereIn("product_id", ids).update({ product_id: null });
        const variationIds = trx.from("product_variations").whereIn("product_id", ids).select("id");
        const linkIds = trx.from("product_attribute_links").whereIn("product_id", ids).select("id");
        await trx.from("product_variation_attributes").whereIn("variation_id", variationIds).delete();
        await trx.from("product_variation_translations").whereIn("variation_id", variationIds).delete();
        await trx
            .from("inventory_movements")
            .whereIn("inventory_item_id", trx.from("inventory_items").whereIn("product_id", ids).select("id"))
            .delete();
        await trx.from("inventory_items").whereIn("product_id", ids).delete();
        await trx.from("cart_items").whereIn("product_id", ids).delete();
        await trx.from("product_variations").whereIn("product_id", ids).delete();
        await trx.from("product_attribute_link_terms").whereIn("link_id", linkIds).delete();
        for (const table of [
            "product_attribute_links",
            "product_custom_attributes",
            "product_reviews",
            "product_translations",
            "product_images",
            "product_category_links",
            "product_brand_links",
            "product_tag_links",
            "product_downloads",
            "product_favorites",
            "coupon_product_constraints",
        ]) {
            await trx.from(table).whereIn("product_id", ids).delete();
        }
        for (const table of ["product_cross_sells", "product_upsells"]) {
            await trx.from(table).whereIn("product_id", ids).orWhereIn("related_product_id", ids).delete();
        }
        await trx.from("product_group_members").whereIn("group_product_id", ids).orWhereIn("member_product_id", ids).delete();
        await trx.from("products").whereIn("id", ids).delete();
    }
}

/* ------------------------------------------------------------------------------------------------
 * Taxonomy
 * --------------------------------------------------------------------------------------------- */

interface FacetAttribute {
    attributeId: number;
    /** Spec row title the facet reads values from. */
    specTitle: string;
    /** Source option title (fa, normalised) → term id. */
    terms: Map<string, number>;
}

interface Taxonomy {
    categoryIds: Map<string, number>;
    brandIds: Map<string, number>;
    tagIds: Map<string, number>;
    /** Variation axis label → attribute id; plus `axisTerms` per `axis value`. */
    axisAttributeIds: Map<string, number>;
    axisTermIds: Map<string, number>;
    facets: FacetAttribute[];
    attributeCount: number;
    /**
     * Product slugs (per locale) that more than one product of this crawl would get. Products are
     * imported in parallel transactions, so those get their source id appended up front instead of
     * racing for the bare slug.
     */
    sharedSlugs: Set<string>;
}

function normalise(text: string): string {
    return text.replace(/‌/g, " ").replace(/\s+/g, " ").trim();
}

async function slugFor(text: string, locale: "fa" | "en", fallback: string): Promise<string> {
    const { slugify } = await import("#services/slug_service");
    try {
        return slugify(text, locale).slice(0, 180).replace(/-+$/, "") || fallback;
    } catch {
        return fallback;
    }
}

/** A slug unique in `table` for `locale` (suffixes `-2`, `-3`, … on collision). */
async function uniqueSlug(trx: TransactionClientContract, table: string, locale: string, base: string): Promise<string> {
    let candidate = base;
    for (let n = 2; await trx.from(table).where({ locale, slug: candidate }).first(); n += 1) candidate = `${base}-${n}`;
    return candidate;
}

/**
 * Categories, brands, attributes and tags for the whole crawl, in one transaction. Idempotent:
 * every row is found again by its stable `dk-…` English slug (or attribute code) on a re-run.
 */
async function buildTaxonomy(preset: DemoShopPreset, crawl: CrawlResult): Promise<Taxonomy> {
    const { currentTrx } = await import("#services/tenant_context");
    const trx = currentTrx();
    const now = new Date();

    /** Categories: roots in preset order, then each product's breadcrumb below its root. */
    const categoryIds = new Map<string, number>();
    const childOrder = new Map<string, number>();
    const ensureCategory = async (
        code: string,
        titleFa: string,
        titleEn: string,
        parentId: number | null,
        order: number,
        icon: string | null = null,
    ) => {
        if (categoryIds.has(code)) return categoryIds.get(code)!;
        const enSlug = `dk-${code}`;
        const existing = await trx
            .from("product_category_translations")
            .where({ locale: "en", slug: enSlug })
            .select("category_id")
            .first();
        let id: number;
        if (existing) {
            id = Number(existing.category_id);
            await trx
                .from("product_categories")
                .where("id", id)
                .update({
                    parent_id: parentId,
                    menu_order: order,
                    /** A preset icon only fills an empty slot — never overwrites a pick made in the admin. */
                    ...(icon ? { icon: trx.raw("COALESCE(icon, ?)", [icon]) } : {}),
                    updated_at: now,
                });
        } else {
            const [row] = await trx
                .table("product_categories")
                .returning("id")
                .insert({
                    parent_id: parentId,
                    menu_order: order,
                    icon,
                    attributes: { dev_demo_shop: { code } },
                    created_at: now,
                    updated_at: now,
                });
            id = Number(row.id);
            const faSlug = await uniqueSlug(trx, "product_category_translations", "fa", await slugFor(titleFa, "fa", enSlug));
            await trx.table("product_category_translations").insert([
                { category_id: id, locale: "fa", name: titleFa, slug: faSlug, created_at: now, updated_at: now },
                { category_id: id, locale: "en", name: titleEn, slug: enSlug, created_at: now, updated_at: now },
            ]);
        }
        categoryIds.set(code, id);
        return id;
    };
    const groupOrder: string[] = [];
    for (const root of preset.roots) if (root.group && !groupOrder.includes(root.group.code)) groupOrder.push(root.group.code);
    for (const [index, root] of preset.roots.entries()) {
        const titleFa = root.titleFa ?? crawl.roots.find((r) => r.code === root.code)?.titleFa ?? root.titleEn;
        const parentId = root.group
            ? await ensureCategory(
                  root.group.code,
                  root.group.titleFa,
                  root.group.titleEn,
                  null,
                  groupOrder.indexOf(root.group.code) + 1,
                  root.group.icon ?? null,
              )
            : null;
        await ensureCategory(root.code, titleFa, root.titleEn, parentId, index + 1, root.icon ?? null);
    }
    /** Children ordered by how many imported products sit under them (busiest first). */
    const counts = new Map<string, number>();
    for (const item of crawl.products)
        for (const crumb of pathBelowRoot(item)) counts.set(crumb.code, (counts.get(crumb.code) ?? 0) + 1);
    for (const item of [...crawl.products].sort((a, b) => pathBelowRoot(a).length - pathBelowRoot(b).length)) {
        let parent = categoryIds.get(item.root)!;
        let parentCode = item.root;
        for (const crumb of pathBelowRoot(item)) {
            const order = (childOrder.get(parentCode) ?? 0) + 1;
            if (!categoryIds.has(crumb.code)) childOrder.set(parentCode, order);
            parent = await ensureCategory(
                crumb.code,
                crumb.titleFa,
                titleCaseFromCode(crumb.code),
                parent,
                1000 - (counts.get(crumb.code) ?? 0),
            );
            parentCode = crumb.code;
        }
    }

    /** Brands (skip "miscellaneous"), with logo + description when the brand endpoint had them. */
    const media = await mediaConfigInTrx();
    const brandIds = new Map<string, number>();
    const brands = new Map<string, NonNullable<CrawledProduct["brand"]>>();
    const brandFiles = new Map<string, string>();
    for (const item of crawl.products) {
        if (!item.brand || item.brand.miscellaneous) continue;
        brands.set(item.brand.code, item.brand);
        if (item.brand.logoUrl && item.files.has(item.brand.logoUrl))
            brandFiles.set(item.brand.code, item.files.get(item.brand.logoUrl)!);
    }
    const { htmlToPlain } = await import("#services/dev_demo_shop/source_digikala");
    for (const [index, brand] of [...brands.values()].entries()) {
        const enSlug = `dk-brand-${brand.code}`;
        const existing = await trx
            .from("product_brand_translations")
            .where({ locale: "en", slug: enSlug })
            .select("brand_id")
            .first();
        if (existing) {
            brandIds.set(brand.code, Number(existing.brand_id));
            continue;
        }
        let logoId: number | null = null;
        const logoFile = brandFiles.get(brand.code);
        if (logoFile && brand.logoUrl)
            logoId = await ingestImage(trx, media, logoFile, brand.logoUrl, brand.titleEn ?? brand.code, `brand-${brand.code}`);
        const [row] = await trx
            .table("product_brands")
            .returning("id")
            .insert({
                image_media_id: logoId,
                menu_order: index + 1,
                attributes: { dev_demo_shop: { code: brand.code } },
                created_at: now,
                updated_at: now,
            });
        const id = Number(row.id);
        const nameEn = brand.titleEn && /[a-z]/i.test(brand.titleEn) ? brand.titleEn : titleCaseFromCode(brand.code);
        const description = paragraphs(neutralizeSource(htmlToPlain(brand.descriptionHtml)).slice(0, 4000)) || null;
        const faSlug = await uniqueSlug(
            trx,
            "product_brand_translations",
            "fa",
            await slugFor(brand.titleFa ?? nameEn, "fa", enSlug),
        );
        await trx.table("product_brand_translations").insert([
            {
                brand_id: id,
                locale: "fa",
                name: brand.titleFa ?? nameEn,
                slug: faSlug,
                description,
                created_at: now,
                updated_at: now,
            },
            { brand_id: id, locale: "en", name: nameEn, slug: enSlug, description: null, created_at: now, updated_at: now },
        ]);
        brandIds.set(brand.code, id);
    }

    /** Variation axes (colour first) → attributes; every axis value → a term (colour terms carry the hex). */
    const axisAttributeIds = new Map<string, number>();
    const axisTermIds = new Map<string, number>();
    const themes = new Map<string, VariantTheme>();
    for (const item of crawl.products)
        for (const theme of variationThemes(item.product.variants)) themes.set(`${theme.axis}|${theme.value}`, theme);
    let attributeCount = 0;
    for (const theme of [...themes.values()].sort((a, b) => Number(b.nature === "color") - Number(a.nature === "color"))) {
        if (!axisAttributeIds.has(theme.axis)) {
            const code = theme.nature === "color" ? "color" : `dk-${await slugFor(theme.axis, "fa", "axis")}`.slice(0, 60);
            axisAttributeIds.set(
                theme.axis,
                await ensureAttribute(
                    trx,
                    code,
                    theme.axis,
                    theme.nature === "color" ? "Color" : titleCaseFromCode(theme.nature),
                ),
            );
            attributeCount += 1;
        }
        const attributeId = axisAttributeIds.get(theme.axis)!;
        const termId = await ensureTerm(trx, attributeId, theme.value, null, theme.hex);
        axisTermIds.set(`${theme.axis}|${theme.value}`, termId);
    }

    /** Filter facets: the source's listing facets that the imported products' specs actually carry. */
    const facets: FacetAttribute[] = [];
    for (const facet of pickFacets(crawl)) {
        const attributeId = await ensureAttribute(trx, facet.code, facet.facet.title, facet.titleEn, true);
        attributeCount += 1;
        const terms = new Map<string, number>();
        for (const option of facet.used) {
            terms.set(normalise(option.titleFa), await ensureTerm(trx, attributeId, option.titleFa, option.titleEn, option.hex));
        }
        facets.push({ attributeId, specTitle: facet.facet.title, terms });
    }

    /** Tags: the source's product tags (fa), shared across products. */
    const tagIds = new Map<string, number>();
    const tagNames = new Set(crawl.products.flatMap((item) => item.product.tags.map(normalise)));
    for (const name of tagNames) {
        const enSlug = `dk-tag-${await slugFor(name, "fa", "tag")}`.slice(0, 180);
        const existing = await trx
            .from("product_tag_translations")
            .where({ locale: "en", slug: enSlug })
            .select("tag_id")
            .first();
        if (existing) {
            tagIds.set(name, Number(existing.tag_id));
            continue;
        }
        const [row] = await trx
            .table("product_tags")
            .returning("id")
            .insert({ attributes: { dev_demo_shop: true }, created_at: now, updated_at: now });
        const id = Number(row.id);
        const faSlug = await uniqueSlug(trx, "product_tag_translations", "fa", await slugFor(name, "fa", enSlug));
        await trx.table("product_tag_translations").insert([
            { tag_id: id, locale: "fa", name, slug: faSlug, created_at: now, updated_at: now },
            { tag_id: id, locale: "en", name, slug: enSlug, created_at: now, updated_at: now },
        ]);
        tagIds.set(name, id);
    }

    const slugCounts = new Map<string, number>();
    for (const item of crawl.products) {
        const nameEn = item.product.titleEn && /[a-z]/i.test(item.product.titleEn) ? item.product.titleEn : item.product.titleFa;
        for (const key of [`fa:${await slugFor(item.product.titleFa, "fa", "")}`, `en:${await slugFor(nameEn, "en", "")}`]) {
            slugCounts.set(key, (slugCounts.get(key) ?? 0) + 1);
        }
    }
    const sharedSlugs = new Set([...slugCounts].filter(([, n]) => n > 1).map(([key]) => key));

    return { categoryIds, brandIds, tagIds, axisAttributeIds, axisTermIds, facets, attributeCount, sharedSlugs };
}

/** The product's breadcrumb entries below its root category (the root itself excluded). */
export function pathBelowRoot(item: Pick<CrawledProduct, "root" | "product">): Array<{ code: string; titleFa: string }> {
    const index = item.product.breadcrumb.findIndex((crumb) => crumb.code === item.root);
    return index === -1 ? [] : item.product.breadcrumb.slice(index + 1);
}

async function ensureAttribute(
    trx: TransactionClientContract,
    code: string,
    nameFa: string,
    nameEn: string,
    hasArchives = false,
): Promise<number> {
    const existing = await trx.from("product_attributes").where("code", code).select("id").first();
    if (existing) return Number(existing.id);
    const now = new Date();
    const [row] = await trx
        .table("product_attributes")
        .returning("id")
        .insert({
            code,
            order_by: "menu_order",
            has_archives: hasArchives,
            attributes: { dev_demo_shop: true },
            created_at: now,
            updated_at: now,
        });
    const id = Number(row.id);
    await trx.table("product_attribute_translations").insert([
        { attribute_id: id, locale: "fa", name: nameFa, created_at: now, updated_at: now },
        { attribute_id: id, locale: "en", name: nameEn, created_at: now, updated_at: now },
    ]);
    return id;
}

/** Find a term of `attributeId` by its Persian name, or create it (colour hex in `attributes.color_hex`). */
async function ensureTerm(
    trx: TransactionClientContract,
    attributeId: number,
    nameFa: string,
    nameEn: string | null,
    hex: string | null,
): Promise<number> {
    const name = normalise(nameFa);
    const existing = await trx
        .from("product_attribute_terms as t")
        .join("product_attribute_term_translations as tr", "tr.term_id", "t.id")
        .where("t.attribute_id", attributeId)
        .where("tr.locale", "fa")
        .where("tr.name", name)
        .select("t.id", "t.attributes")
        .first();
    const validHex = hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : null;
    if (existing) {
        const attrs = (existing.attributes ?? {}) as Record<string, unknown>;
        if (validHex && attrs.color_hex !== validHex) {
            await trx
                .from("product_attribute_terms")
                .where("id", existing.id)
                .update({ attributes: { ...attrs, color_hex: validHex } });
        }
        return Number(existing.id);
    }
    const now = new Date();
    const count = await trx.from("product_attribute_terms").where("attribute_id", attributeId).count("* as n").first();
    const [row] = await trx
        .table("product_attribute_terms")
        .returning("id")
        .insert({
            attribute_id: attributeId,
            menu_order: Number(count?.n ?? 0) + 1,
            attributes: { dev_demo_shop: true, ...(validHex ? { color_hex: validHex } : {}) },
            created_at: now,
            updated_at: now,
        });
    const id = Number(row.id);
    const en = nameEn ? nameEn.replace(/-/g, " ").trim() : name;
    const slugBase = await slugFor(nameEn ?? name, nameEn ? "en" : "fa", `term-${id}`);
    const slug = `${slugBase}-${id}`.slice(0, 190);
    await trx.table("product_attribute_term_translations").insert([
        { term_id: id, locale: "fa", name, slug, created_at: now, updated_at: now },
        { term_id: id, locale: "en", name: en || name, slug, created_at: now, updated_at: now },
    ]);
    return id;
}

/**
 * Choose up to {@link MAX_FACET_ATTRIBUTES} listing facets as storefront filters: an `attribute_*`
 * facet whose title matches a spec row and whose options match that row's values on enough of the
 * imported products. Only the options actually used become terms.
 */
export function pickFacets(crawl: Pick<CrawlResult, "facets" | "products">): Array<{
    code: string;
    titleEn: string;
    facet: SourceFacet;
    used: SourceFacet["options"];
    coverage: number;
}> {
    const seen = new Map<string, SourceFacet>();
    for (const list of crawl.facets.values()) {
        for (const facet of list) {
            if (!facet.key.startsWith("attribute_")) continue;
            const known = seen.get(facet.key);
            if (!known) seen.set(facet.key, { ...facet, options: [...facet.options] });
            else
                for (const option of facet.options)
                    if (!known.options.some((o) => String(o.id) === String(option.id))) known.options.push(option);
        }
    }
    const scored = [...seen.values()].map((facet) => {
        const byTitle = new Map(facet.options.map((o) => [normalise(o.titleFa), o]));
        const used = new Map<string, SourceFacet["options"][number]>();
        let coverage = 0;
        for (const item of crawl.products) {
            const values = specRowValues(item, facet.title);
            const hits = values
                .map((v) => byTitle.get(normalise(v)))
                .filter((o): o is SourceFacet["options"][number] => o !== undefined);
            if (hits.length > 0) coverage += 1;
            for (const hit of hits) used.set(String(hit.id), hit);
        }
        return {
            code: `dk-${facet.key.replace(/^attribute_/, "f")}`,
            titleEn: facetTitleEn(facet),
            facet,
            used: [...used.values()],
            coverage,
        };
    });
    const minimum = Math.max(2, Math.ceil(crawl.products.length * MIN_FACET_COVERAGE));
    return scored
        .filter((s) => s.coverage >= minimum && s.used.length >= 2 && s.used.length <= 40)
        .sort((a, b) => b.coverage - a.coverage)
        .slice(0, MAX_FACET_ATTRIBUTES);
}

function facetTitleEn(facet: SourceFacet): string {
    const sample = facet.options.find((o) => o.titleEn && /[a-z]/i.test(o.titleEn))?.titleEn;
    return sample ? `${facet.title}` : facet.title;
}

export function specRowValues(item: Pick<CrawledProduct, "product">, title: string): string[] {
    const wanted = normalise(title);
    for (const group of item.product.specs) {
        for (const row of group.rows) if (normalise(row.title) === wanted) return row.values;
    }
    return [];
}

/* ------------------------------------------------------------------------------------------------
 * Products
 * --------------------------------------------------------------------------------------------- */

interface MediaConfig {
    variants: VariantSpec[];
    organizeByDate: boolean;
}

async function mediaConfig(tenantId: number): Promise<MediaConfig> {
    const { forEachTenant } = await import("#services/tenant_runner");
    let config!: MediaConfig;
    await forEachTenant(async () => {
        config = await mediaConfigInTrx();
    }, tenantId);
    return config;
}

async function mediaConfigInTrx(): Promise<MediaConfig> {
    const { toMediaUploadConfig } = await import("#transformers/media_settings_transformer");
    const { default: SettingsService } = await import("#services/settings_service");
    const config = toMediaUploadConfig(await new SettingsService().all("media"));
    return { variants: config.variants, organizeByDate: config.organizeByDate };
}

/**
 * Ingest one cached image through the real pipeline (WebP original + variants in the tenant's bucket
 * prefix), or reuse the tenant's existing media row for the same source URL.
 */
async function ingestImage(
    trx: TransactionClientContract,
    media: MediaConfig,
    file: string,
    sourceUrl: string,
    alt: string,
    name: string,
): Promise<number> {
    const existing = await trx
        .from("media")
        .whereRaw("attributes->'dev_demo_shop'->>'image_url' = ?", [sourceUrl])
        .select("id")
        .first();
    if (existing) return Number(existing.id);
    const { ingestFile } = await import("#services/media_storage");
    const filename = `${name}.jpg`;
    const saved = await ingestFile(file, { variants: media.variants, organizeByDate: media.organizeByDate, filename });
    const now = new Date();
    const [row] = await trx
        .table("media")
        .returning("id")
        .insert({
            kind: "image",
            url: saved.url,
            mime: saved.mime ?? "image/webp",
            size_bytes: saved.sizeBytes,
            width: saved.width,
            height: saved.height,
            alt: alt.slice(0, 250),
            title: alt.slice(0, 250),
            filename,
            attributes: { variants: saved.variants, dev_demo_shop: { image_url: sourceUrl } },
            created_at: now,
            updated_at: now,
        });
    return Number(row.id);
}

/** Variant themes that actually vary across the product's variants (an axis with one value is dropped). */
export function variationThemes(variants: SourceVariant[]): VariantTheme[] {
    const byAxis = new Map<string, Set<string>>();
    for (const variant of variants)
        for (const theme of variant.themes) {
            if (!byAxis.has(theme.axis)) byAxis.set(theme.axis, new Set());
            byAxis.get(theme.axis)!.add(theme.value);
        }
    const varying = new Set([...byAxis].filter(([, values]) => values.size > 1).map(([axis]) => axis));
    const out = new Map<string, VariantTheme>();
    for (const variant of variants)
        for (const theme of variant.themes) if (varying.has(theme.axis)) out.set(`${theme.axis}|${theme.value}`, theme);
    return [...out.values()];
}

/**
 * One sellable variation per distinct combination of the varying axes: the source lists the same
 * colour once per seller/warranty, so the in-stock, cheapest offer wins.
 */
export function collapseVariants(
    variants: SourceVariant[],
): Array<{ key: string; variant: SourceVariant; themes: VariantTheme[] }> {
    const varying = new Set(variationThemes(variants).map((t) => t.axis));
    const best = new Map<string, { key: string; variant: SourceVariant; themes: VariantTheme[] }>();
    const rank = (v: SourceVariant) => [v.status === "marketable" ? 0 : 1, v.sellingPrice ?? Number.MAX_SAFE_INTEGER] as const;
    for (const variant of variants) {
        const themes = variant.themes.filter((t) => varying.has(t.axis)).sort((a, b) => a.axis.localeCompare(b.axis));
        const key = themes.map((t) => `${t.axis}=${t.value}`).join("|");
        const current = best.get(key);
        if (!current) {
            best.set(key, { key, variant, themes });
            continue;
        }
        const [a1, a2] = rank(variant);
        const [b1, b2] = rank(current.variant);
        if (a1 < b1 || (a1 === b1 && a2 < b2)) best.set(key, { key, variant, themes });
    }
    return [...best.values()];
}

async function importProduct(
    item: CrawledProduct,
    taxonomy: Taxonomy,
    media: MediaConfig,
    prefix: string,
    options: ImportOptions,
): Promise<{ variations: number; images: number; reviews: number; specRows: number } | null> {
    const { currentTrx } = await import("#services/tenant_context");
    const trx = currentTrx();
    const p = item.product;
    const sku = `${prefix}${p.id}`;
    const existing = await trx
        .from("products")
        .whereRaw("lower(sku) = lower(?)", [sku])
        .whereNull("deleted_at")
        .select("id")
        .first();
    if (existing && !options.refresh) return null;
    if (existing) await deleteProducts(trx, [Number(existing.id)]);

    const now = new Date();
    const combos = collapseVariants(p.variants);
    const variable = combos.length > 1 && combos.every((c) => c.themes.length > 0);
    const lead = [...combos].sort((a, b) => (a.variant.sellingPrice ?? Infinity) - (b.variant.sellingPrice ?? Infinity))[0]!
        .variant;
    const prices = demoPrices(lead.sellingPrice, lead.rrpPrice);
    const offerEnds = lead.isIncredible && lead.offerEndsAt ? lead.offerEndsAt : null;

    /** Images: gallery (main first) through the media pipeline. */
    const gallery: number[] = [];
    for (const [index, url] of p.images.slice(0, options.gallery).entries()) {
        const file = item.files.get(url);
        if (!file) continue;
        gallery.push(await ingestImage(trx, media, file, url, p.titleFa, `dk-${p.id}-${index + 1}`));
    }
    const hosted = new Map<string, string>();
    for (const section of p.expertSections) {
        for (const block of section.blocks) {
            if (block.kind !== "image" || hosted.has(block.url) || !item.files.has(block.url)) continue;
            const id = await ingestImage(
                trx,
                media,
                item.files.get(block.url)!,
                block.url,
                p.titleFa,
                `dk-${p.id}-review-${hosted.size + 1}`,
            );
            const row = await trx.from("media").where("id", id).select("url").first();
            if (row) hosted.set(block.url, String(row.url));
        }
    }

    const attributes = {
        dev_demo_shop: {
            source: p.source,
            source_id: p.id,
            shop: options.preset.slug,
            rating: p.rating,
            badges: p.badges,
            videos: p.videos,
            seo: p.seo,
            min_price_last_month: p.minPriceLastMonth,
            comments_total: p.commentsCount,
            questions_total: p.questionsCount,
            has_size_guide: p.hasSizeGuide,
            special_offer:
                lead.isIncredible || lead.isPromotion
                    ? { incredible: lead.isIncredible, promotion: lead.isPromotion, ends_at: offerEnds }
                    : null,
            imported_at: now.toISOString(),
        },
    };
    const [productRow] = await trx
        .table("products")
        .returning("id")
        .insert({
            type: variable ? "variable" : "simple",
            sku,
            status: "publish",
            catalog_visibility: "visible",
            featured: (p.rating?.count ?? 0) > 2000,
            regular_price: prices?.regular ?? null,
            sale_price: prices?.sale ?? null,
            sale_ends_at: prices?.sale && offerEnds ? offerEnds : null,
            weight_grams: p.weightGrams,
            length_mm: p.dimensionsMm?.length ?? null,
            width_mm: p.dimensionsMm?.width ?? null,
            height_mm: p.dimensionsMm?.height ?? null,
            reviews_allowed: true,
            menu_order: 0,
            attributes,
            created_at: now,
            updated_at: now,
        });
    const productId = Number(productRow.id);

    /** Translations: fa (full content) + en (English title when the source has one). */
    const description = neutralizeSource(buildDescriptionHtml(p.description, p.expertSections, hosted, p.titleFa)).slice(
        0,
        MAX_DESCRIPTION,
    );
    const shortDescription = p.description ? neutralizeSource(p.description.split("\n")[0]!).slice(0, 480) : null;
    const nameEn = p.titleEn && /[a-z]/i.test(p.titleEn) ? p.titleEn : p.titleFa;
    const productSlug = async (text: string, locale: "fa" | "en") => {
        const base = await slugFor(text, locale, `dk-${p.id}`);
        const own = taxonomy.sharedSlugs.has(`${locale}:${base}`) ? `${base}-${p.id}` : base;
        return uniqueSlug(trx, "product_translations", locale, own);
    };
    const faSlug = await productSlug(p.titleFa, "fa");
    const enSlug = await productSlug(nameEn, "en");
    await trx.table("product_translations").insert([
        {
            product_id: productId,
            locale: "fa",
            name: p.titleFa.slice(0, 300),
            slug: faSlug,
            description: description || null,
            short_description: shortDescription,
            key_features:
                p.keyFeatures.length > 0 ? JSON.stringify(p.keyFeatures.slice(0, 12).map((f) => neutralizeSource(f))) : null,
            warranty: neutralizeSource(lead.warranty ?? p.warranty),
            created_at: now,
            updated_at: now,
        },
        {
            product_id: productId,
            locale: "en",
            name: nameEn.slice(0, 300),
            slug: enSlug,
            description: null,
            short_description: null,
            key_features: null,
            warranty: null,
            created_at: now,
            updated_at: now,
        },
    ]);

    for (const [position, mediaId] of gallery.entries()) {
        await trx
            .table("product_images")
            .insert({ product_id: productId, media_id: mediaId, position, created_at: now, updated_at: now });
    }

    /** Categories: every level of the path, so parent category pages list the product too. */
    const group = options.preset.roots.find((root) => root.code === item.root)?.group;
    const path = [...(group ? [group.code] : []), item.root, ...pathBelowRoot(item).map((c) => c.code)];
    for (const code of [...path].reverse()) {
        const categoryId = taxonomy.categoryIds.get(code);
        if (categoryId)
            await trx
                .table("product_category_links")
                .insert({ product_id: productId, category_id: categoryId, created_at: now, updated_at: now });
    }
    const brandId = p.brand ? taxonomy.brandIds.get(p.brand.code) : undefined;
    if (brandId)
        await trx
            .table("product_brand_links")
            .insert({ product_id: productId, brand_id: brandId, created_at: now, updated_at: now });
    for (const tag of new Set(p.tags.map(normalise))) {
        const tagId = taxonomy.tagIds.get(tag);
        if (tagId)
            await trx
                .table("product_tag_links")
                .insert({ product_id: productId, tag_id: tagId, created_at: now, updated_at: now });
    }

    /** Specifications: every row, grouped. */
    let specRows = 0;
    for (const group of p.specs) {
        for (const row of group.rows) {
            if (specRows >= MAX_SPEC_ROWS) break;
            await trx.table("product_custom_attributes").insert({
                product_id: productId,
                position: specRows,
                name: row.title.slice(0, 200),
                values: JSON.stringify(row.values.map((v) => neutralizeSource(v).slice(0, MAX_SPEC_VALUE)).slice(0, 50)),
                visible: true,
                group_name: group.title.slice(0, 200),
                created_at: now,
                updated_at: now,
            });
            specRows += 1;
        }
    }

    /** Variation axes + facet filters as attribute links. */
    let position = 0;
    const axes = variable ? [...new Set(combos.flatMap((c) => c.themes.map((t) => t.axis)))] : [];
    for (const axis of axes) {
        const attributeId = taxonomy.axisAttributeIds.get(axis)!;
        const termIds = [
            ...new Set(
                combos.flatMap((c) =>
                    c.themes.filter((t) => t.axis === axis).map((t) => taxonomy.axisTermIds.get(`${axis}|${t.value}`)!),
                ),
            ),
        ];
        const isColor = combos.some((c) => c.themes.some((t) => t.axis === axis && t.nature === "color"));
        await insertLink(trx, productId, attributeId, position++, true, true, isColor ? "color_swatch" : "pills", termIds);
    }
    for (const facet of taxonomy.facets) {
        const termIds = specRowValues(item, facet.specTitle)
            .map((v) => facet.terms.get(normalise(v)))
            .filter((id): id is number => id !== undefined);
        if (termIds.length > 0)
            await insertLink(trx, productId, facet.attributeId, position++, false, false, "dropdown", [...new Set(termIds)]);
    }

    /** Variations with their own price, stock, SKU and image; or one inventory row for a simple product. */
    let variations = 0;
    if (variable) {
        let defaultVariationId: number | null = null;
        for (const [index, combo] of combos.entries()) {
            const v = combo.variant;
            const vPrices = demoPrices(v.sellingPrice, v.rrpPrice) ?? prices;
            let imageId: number | null = null;
            if (v.imageUrl && item.files.has(v.imageUrl)) {
                imageId = await ingestImage(
                    trx,
                    media,
                    item.files.get(v.imageUrl)!,
                    v.imageUrl,
                    p.titleFa,
                    `dk-${p.id}-v${v.id}`,
                );
            }
            const [row] = await trx
                .table("product_variations")
                .returning("id")
                .insert({
                    product_id: productId,
                    sku: `${sku}-${v.id}`,
                    regular_price: vPrices?.regular ?? null,
                    sale_price: vPrices?.sale ?? null,
                    sale_ends_at: vPrices?.sale && v.isIncredible && v.offerEndsAt ? v.offerEndsAt : null,
                    image_media_id: imageId,
                    manage_stock_mode: "own",
                    menu_order: index,
                    status: "active",
                    attributes: { dev_demo_shop: { source_variant_id: v.id, warranty: v.warranty } },
                    created_at: now,
                    updated_at: now,
                });
            const variationId = Number(row.id);
            if (v.id === lead.id) defaultVariationId = variationId;
            for (const theme of combo.themes) {
                await trx.table("product_variation_attributes").insert({
                    variation_id: variationId,
                    attribute_id: taxonomy.axisAttributeIds.get(theme.axis)!,
                    term_id: taxonomy.axisTermIds.get(`${theme.axis}|${theme.value}`)!,
                    created_at: now,
                    updated_at: now,
                });
            }
            await insertInventory(trx, productId, variationId, v.status === "marketable" ? demoStock(v.id) : 0);
            variations += 1;
        }
        if (defaultVariationId !== null)
            await trx.from("products").where("id", productId).update({ default_variation_id: defaultVariationId });
    } else {
        await insertInventory(trx, productId, null, lead.status === "marketable" ? demoStock(p.id) : 0);
    }

    /** Reviews: anonymized author, PII-stripped text, approved so the storefront shows them. */
    let reviews = 0;
    for (const review of pickReviews(item.reviews)) {
        const body = cleanUserText(neutralizeSource(review.body), 3);
        if (!body) continue;
        const cleanList = (list: string[]) =>
            list
                .map((entry) => cleanUserText(entry))
                .filter((entry): entry is string => entry !== null)
                .slice(0, 10);
        const createdAt = review.createdAt ?? now;
        await trx.table("product_reviews").insert({
            product_id: productId,
            customer_id: null,
            reviewer_name: fakePersianName(`${p.source}:${review.id}`),
            reviewer_email: fakeReviewerEmail(`${p.source}:${review.id}`),
            title: review.title ? (cleanUserText(review.title)?.slice(0, 255) ?? null) : null,
            body: body.slice(0, 5000),
            rating: review.rating,
            status: "approved",
            verified: review.isBuyer,
            pros: JSON.stringify(cleanList(review.pros)),
            cons: JSON.stringify(cleanList(review.cons)),
            recommended: review.recommended,
            created_at: createdAt,
            updated_at: createdAt,
        });
        reviews += 1;
    }

    /** Category image: the first imported product's main photo, when the category has none yet. */
    if (gallery.length > 0) {
        await trx
            .from("product_categories")
            .whereIn(
                "id",
                path.map((code) => taxonomy.categoryIds.get(code)).filter((id): id is number => id !== undefined),
            )
            .whereNull("image_media_id")
            .update({ image_media_id: gallery[0] });
    }

    return { variations, images: gallery.length, reviews, specRows };
}

async function insertLink(
    trx: TransactionClientContract,
    productId: number,
    attributeId: number,
    position: number,
    visible: boolean,
    usedForVariation: boolean,
    displayType: string,
    termIds: number[],
): Promise<void> {
    const now = new Date();
    const [link] = await trx.table("product_attribute_links").returning("id").insert({
        product_id: productId,
        attribute_id: attributeId,
        position,
        visible,
        used_for_variation: usedForVariation,
        display_type: displayType,
        created_at: now,
        updated_at: now,
    });
    for (const [index, termId] of termIds.entries()) {
        await trx
            .table("product_attribute_link_terms")
            .insert({ link_id: Number(link.id), term_id: termId, position: index, created_at: now, updated_at: now });
    }
}

async function insertInventory(
    trx: TransactionClientContract,
    productId: number,
    variationId: number | null,
    quantity: number,
): Promise<void> {
    const now = new Date();
    await trx.table("inventory_items").insert({
        product_id: productId,
        variation_id: variationId,
        location_id: null,
        stock_quantity: quantity,
        manage_stock: true,
        backorders: "no",
        low_stock_threshold: 3,
        stock_status: quantity > 0 ? "instock" : "outofstock",
        created_at: now,
        updated_at: now,
    });
}

/**
 * Related products: the source does not expose its recommendations to guests (the endpoints answer
 * 403/404), so each product gets up to 6 **cross-sells** from its own leaf category (most-reviewed
 * first) and up to 3 **upsells** — pricier products of the same category. Rebuilt on every run.
 */
async function linkRelated(prefix: string): Promise<number> {
    const { currentTrx } = await import("#services/tenant_context");
    const trx = currentTrx();
    const rows = (await trx
        .from("products as p")
        .whereILike("p.sku", `${prefix}%`)
        .whereNull("p.deleted_at")
        .select(
            "p.id",
            "p.regular_price",
            trx.raw("coalesce((p.attributes->'dev_demo_shop'->'rating'->>'count')::int, 0) as popularity"),
        )) as Array<{
        id: number;
        regular_price: number | null;
        popularity: number;
    }>;
    if (rows.length === 0) return 0;
    const ids = rows.map((r) => Number(r.id));
    const links = (await trx
        .from("product_category_links as l")
        .whereIn("l.product_id", ids)
        .select("l.product_id", "l.category_id")) as Array<{ product_id: number; category_id: number }>;
    const parents = new Set(
        (
            (await trx.from("product_categories").whereNotNull("parent_id").select("parent_id")) as Array<{ parent_id: number }>
        ).map((r) => Number(r.parent_id)),
    );
    /** Leaf category of a product = a linked category that is nobody's parent among its links. */
    const leafOf = new Map<number, number>();
    for (const link of links) {
        const pid = Number(link.product_id);
        const cid = Number(link.category_id);
        if (!parents.has(cid) || !leafOf.has(pid)) leafOf.set(pid, cid);
    }
    /** Products per linked category (every level), most-reviewed first. */
    const byCategory = new Map<number, typeof rows>();
    const rowById = new Map(rows.map((row) => [Number(row.id), row]));
    for (const link of links) {
        const row = rowById.get(Number(link.product_id));
        if (!row) continue;
        const cid = Number(link.category_id);
        if (!byCategory.has(cid)) byCategory.set(cid, []);
        byCategory.get(cid)!.push(row);
    }
    for (const list of byCategory.values()) list.sort((a, b) => Number(b.popularity) - Number(a.popularity));
    const categoriesOf = new Map<number, number[]>();
    for (const link of links) {
        const pid = Number(link.product_id);
        if (!categoriesOf.has(pid)) categoriesOf.set(pid, []);
        categoriesOf.get(pid)!.push(Number(link.category_id));
    }
    await trx.from("product_cross_sells").whereIn("product_id", ids).delete();
    await trx.from("product_upsells").whereIn("product_id", ids).delete();
    const now = new Date();
    let count = 0;
    for (const row of rows) {
        const pid = Number(row.id);
        const leaf = leafOf.get(pid);
        /** Same leaf category first, then the product's broader categories. */
        const order = [...(leaf === undefined ? [] : [leaf]), ...(categoriesOf.get(pid) ?? []).filter((c) => c !== leaf)];
        const seen = new Set<number>([pid]);
        const others: typeof rows = [];
        for (const cid of order) {
            for (const other of byCategory.get(cid) ?? []) {
                if (seen.has(Number(other.id))) continue;
                seen.add(Number(other.id));
                others.push(other);
            }
        }
        for (const [position, other] of others.slice(0, 6).entries()) {
            await trx
                .table("product_cross_sells")
                .insert({ product_id: row.id, related_product_id: other.id, position, created_at: now, updated_at: now });
            count += 1;
        }
        const price = Number(row.regular_price ?? 0);
        const pricier = others
            .slice(0, 30)
            .filter((r) => Number(r.regular_price ?? 0) > price)
            .sort((a, b) => Number(a.regular_price) - Number(b.regular_price));
        for (const [position, other] of pricier.slice(0, 3).entries()) {
            await trx
                .table("product_upsells")
                .insert({ product_id: row.id, related_product_id: other.id, position, created_at: now, updated_at: now });
            count += 1;
        }
    }
    return count;
}

/**
 * "Helpful / not helpful" votes for the imported reviews. The source's like / dislike tallies are
 * never copied into the counters (nobody stands behind those numbers); instead they become real
 * `product_review_votes` rows by the shop's demo customers (`planDemoVotes`: distinct voters, capped at
 * the roster), and the counters are recomputed from those rows. Reviews are matched to the source by
 * their deterministic anonymized email. Idempotent: a review that already has votes is skipped, so a
 * re-run (or a run over a shop imported before votes existed) only fills the gaps. A shop without
 * customers gets no votes.
 */
export async function seedReviewVotes(tenantId: number, crawl: CrawlResult, log: (message: string) => void): Promise<number> {
    const tallies = new Map<string, { likes: number; dislikes: number }>();
    for (const item of crawl.products) {
        for (const review of item.reviews) {
            if (review.likes > 0 || review.dislikes > 0) {
                tallies.set(fakeReviewerEmail(`${item.product.source}:${review.id}`), {
                    likes: review.likes,
                    dislikes: review.dislikes,
                });
            }
        }
    }
    if (tallies.size === 0) return 0;
    const admin = db.connection("postgres_admin");
    const customers = (await admin.from("customers").where("tenant_id", tenantId).orderBy("id").select("id")) as Array<{
        id: number | string;
    }>;
    const customerIds = customers.map((row) => Number(row.id));
    if (customerIds.length === 0) {
        log("review votes: the shop has no customers yet — skipped (counters stay at zero)");
        return 0;
    }
    const emails = [...tallies.keys()];
    let created = 0;
    await admin.transaction(async (trx) => {
        await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
        const reviews: Array<{ id: number | string; customer_id: number | string | null; reviewer_email: string }> = [];
        for (let i = 0; i < emails.length; i += 1000) {
            reviews.push(
                ...((await trx
                    .from("product_reviews")
                    .where("tenant_id", tenantId)
                    .whereIn("reviewer_email", emails.slice(i, i + 1000))
                    .whereNotExists((sub) => sub.from("product_review_votes").whereRaw("review_id = product_reviews.id"))
                    .select("id", "customer_id", "reviewer_email")) as typeof reviews),
            );
        }
        const now = new Date();
        let batch: Array<Record<string, unknown>> = [];
        const flush = async () => {
            if (batch.length === 0) return;
            await trx.table("product_review_votes").insert(batch);
            created += batch.length;
            batch = [];
        };
        for (const review of reviews) {
            const plan = planDemoVotes(
                Number(review.id),
                tallies.get(review.reviewer_email)!,
                customerIds,
                review.customer_id === null ? null : Number(review.customer_id),
            );
            for (const vote of plan) {
                batch.push({
                    tenant_id: tenantId,
                    review_id: Number(review.id),
                    customer_id: vote.customerId,
                    value: vote.value,
                    created_at: now,
                    updated_at: now,
                });
            }
            if (batch.length >= 2000) await flush();
        }
        await flush();
        const ids = reviews.map((review) => Number(review.id));
        for (let i = 0; i < ids.length; i += 1000) {
            await trx.rawQuery(
                `UPDATE product_reviews r SET
                    likes_count = (SELECT count(*) FROM product_review_votes v WHERE v.review_id = r.id AND v.value = 1),
                    dislikes_count = (SELECT count(*) FROM product_review_votes v WHERE v.review_id = r.id AND v.value = -1)
                 WHERE r.id = ANY(?)`,
                [ids.slice(i, i + 1000)],
            );
        }
        log(`review votes: ${created} votes by ${customerIds.length} demo customers on ${reviews.length} reviews`);
    });
    return created;
}

/**
 * Demo orders over the last 90 days against the imported products, through the bulk generator in
 * orders-only mode (`catalog: false`): it tops the tenant's bulk customers up to a small roster and
 * inserts orders until `orders` exist, so a re-run adds none.
 */
async function seedOrders(tenantId: number, prefix: string, orders: number, log: (message: string) => void): Promise<number> {
    const { runWithTenant } = await import("#services/tenant_context");
    const { default: BulkDatasetSeeder } = await import("#database/seed_modules/dev/bulk_dataset_seeder");
    const admin = db.connection("postgres_admin");
    const customers = await admin
        .from("users")
        .where("tenant_id", tenantId)
        .whereILike("email", "%@bulk.raayti.dev")
        .count("* as n")
        .first();
    const users = Math.max(Number(customers?.n ?? 0), Math.ceil(orders * 0.75) + 20);
    const before = await countBulkOrders(tenantId);
    await admin.transaction(async (trx) => {
        await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
        await runWithTenant(BigInt(tenantId), trx, async () => {
            await new BulkDatasetSeeder(trx)
                .setOptions({
                    catalog: false,
                    products: 0,
                    users,
                    orders: before + Math.max(0, orders - before),
                    reviews: 0,
                    images: false,
                    orderSkuPrefix: prefix,
                    orderWindowDays: 90,
                    orderMaxLines: 3,
                    orderMaxQuantity: 2,
                })
                .run();
        });
    });
    const after = await countBulkOrders(tenantId);
    log(`orders: ${after - before} created (${after} demo orders in the shop)`);
    return after - before;
}

async function countBulkOrders(tenantId: number): Promise<number> {
    const row = await db
        .connection("postgres_admin")
        // oxlint-disable-next-line raayti/orders-listed-scope -- dev demo data, by the ids it made itself
        .from("orders")
        .where("tenant_id", tenantId)
        .whereRaw("attributes->>'bulk_seed' = 'true'")
        .count("* as n")
        .first();
    return Number(row?.n ?? 0);
}
