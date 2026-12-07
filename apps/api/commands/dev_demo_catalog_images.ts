import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

import type { DigikalaClient, DigikalaProduct, DigikalaProductDetail } from "#services/dev_demo_catalog/digikala";
import type { DemoProductHint } from "#services/dev_demo_catalog/matcher";
import type { VariantSpec } from "#transformers/media_settings_transformer";

/**
 * **LOCAL DEVELOPMENT ONLY.** Give the bulk demo catalog (`BULK-*` products from
 * `db:bulk-seed` / the dev seed) real product photos from digikala.com so the storefront can be
 * tested like a real shop — and, with `--realistic`, real names, brands and prices too.
 *
 * For every demo product (per tenant): recover what it is (leaf category, brand, model) from the
 * taxonomy that generated it, search Digikala's public API with the leaf's terms
 * (`#services/dev_demo_catalog/category_terms`), pick the best hit (`…/matcher`), and attach its main
 * image plus up to `--gallery` gallery images through the real media pipeline (WebP + variants under
 * `tenants/<id>/media/…` in the media bucket), replacing the placeholder links. Demo media rows carry
 * `attributes.dev_demo` — a product that already has one is skipped unless `--refresh`.
 *
 * Boundaries (the photos are Digikala's / the brands'): refuses to run when `app.inProduction` or
 * `NODE_ENV=production`; never wired into seeders, CI, images or deploys; downloads + API JSON are
 * cached outside the repo (`~/calibra-org/research/digikala-storefront/demo-cache/` by default, and a
 * cache dir inside the checkout is refused). Fetching is sequential with a 1.5s gap, read-only GETs,
 * failures skipped.
 *
 *   node ace dev:demo-catalog-images --tenant=aurora --dry-run      # print planned matches only
 *   node ace dev:demo-catalog-images --tenant=aurora                # attach photos
 *   node ace dev:demo-catalog-images --tenant=aurora --realistic    # + names / brand / prices
 *   node ace dev:demo-catalog-images --category=bk-headphones --limit=5 --refresh
 */
export default class DevDemoCatalogImages extends BaseCommand {
    static commandName = "dev:demo-catalog-images";
    static description = "LOCAL DEV ONLY — attach real Digikala photos (and with --realistic names/prices) to the demo catalog";

    static options: CommandOptions = {
        startApp: true,
    };

    /** Test seam: Japa swaps in a fixture-serving fetch so the suite never touches the network. */
    static fetchImpl: typeof fetch | null = null;

    @flags.string({ description: "Tenant slug or id. Defaults to every tenant." })
    declare tenant?: string;

    @flags.number({ description: "Process at most N products per tenant (after skipping done ones)." })
    declare limit?: number;

    @flags.string({ description: "Only products whose leaf category is this slug (e.g. bk-headphones or headphones)." })
    declare category?: string;

    @flags.boolean({
        description: "Attach matched photos (default). --no-match with --realistic only renames/reprices.",
        default: true,
    })
    declare match: boolean;

    @flags.boolean({ description: "Also overwrite name (fa/en), brand and price from the matched product.", default: false })
    declare realistic: boolean;

    @flags.boolean({ description: "Print the planned matches; write nothing to the database or bucket.", default: false })
    declare dryRun: boolean;

    @flags.boolean({ description: "Ignore the cache and redo products that already have demo photos.", default: false })
    declare refresh: boolean;

    @flags.number({ description: "Gallery images per product besides the main one (0–3).", default: 3 })
    declare gallery: number;

    @flags.number({ description: "Milliseconds between Digikala requests (min 1000 outside tests).", default: 1500 })
    declare delay: number;

    @flags.string({ description: "Cache directory (must be outside the repository)." })
    declare cacheDir?: string;

    async run() {
        const { default: app } = await import("@adonisjs/core/services/app");
        const guard = await import("#services/dev_demo_catalog/guard");
        let cacheDir: string;
        try {
            guard.assertDemoCatalogAllowed(guard.demoGuardEnv(app.inProduction));
            cacheDir = guard.assertCacheOutsideRepo(
                this.cacheDir || guard.defaultDemoCacheDir(),
                guard.checkoutRoot(app.makePath("../..")),
            );
        } catch (error) {
            return this.fail((error as Error).message);
        }

        const tenants = await this.resolveTenants();
        if (tenants === null) return;
        if (tenants.length === 0) {
            this.logger.warning("No tenants found — nothing to do.");
            return;
        }

        const { DigikalaClient } = await import("#services/dev_demo_catalog/digikala");
        const isTest = app.nodeEnvironment === "test";
        const client = new DigikalaClient({
            cacheDir,
            delayMs: isTest ? Math.max(0, this.delay) : Math.max(1000, this.delay),
            refresh: this.refresh,
            fetchImpl: DevDemoCatalogImages.fetchImpl ?? undefined,
            onFailure: (message) => this.logger.warning(`skip: ${message}`),
        });
        this.logger.info(`Cache: ${cacheDir}`);

        for (const tenant of tenants) {
            await this.processTenant(tenant, client);
        }
        this.logger.info(
            `Digikala requests: ${client.stats.network} network, ${client.stats.cached} from cache, ${client.stats.failed} skipped.`,
        );
    }

    private fail(message: string): void {
        this.logger.error(message);
        this.exitCode = 1;
    }

    /** `--tenant` (slug or id) or every live tenant, read on the BYPASSRLS admin connection. */
    private async resolveTenants(): Promise<Array<{ id: number; slug: string }> | null> {
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const query = db
            .connection("postgres_admin")
            .from("tenants")
            .whereNull("deleted_at")
            .orderBy("id", "asc")
            .select("id", "slug");
        if (this.tenant) {
            const key = this.tenant.trim();
            if (/^\d+$/.test(key)) query.where("id", Number(key));
            else query.where("slug", key);
        }
        const rows = (await query) as Array<{ id: number | string; slug: string }>;
        if (this.tenant && rows.length === 0) {
            this.fail(`Tenant "${this.tenant}" not found.`);
            return null;
        }
        return rows.map((row) => ({ id: Number(row.id), slug: row.slug }));
    }

    private async processTenant(tenant: { id: number; slug: string }, client: DigikalaClient): Promise<void> {
        const { forEachTenant } = await import("#services/tenant_runner");
        const { BULK_CATEGORY_TREE } = await import("#database/seed_modules/dev/bulk_catalog_taxonomy");
        const { DEMO_CATEGORY_TERMS } = await import("#services/dev_demo_catalog/category_terms");
        const matcher = await import("#services/dev_demo_catalog/matcher");

        let products: DemoProduct[] = [];
        await forEachTenant(async () => {
            products = await loadDemoProducts();
        }, tenant.id);

        const categoryFilter = this.category ? (this.category.startsWith("bk-") ? this.category : `bk-${this.category}`) : null;
        const used = new Set<number>(products.flatMap((p) => (p.demoDkp === null ? [] : [p.demoDkp])));
        const plans: Plan[] = [];
        const unmatched: string[] = [];
        let skipped = 0;
        let considered = 0;

        for (const product of products) {
            const hint = matcher.productHint(
                { nameEn: product.nameEn, nameFa: product.nameFa, categorySlugs: product.categorySlugs },
                BULK_CATEGORY_TREE,
            );
            if (categoryFilter && hint?.leafSlug !== categoryFilter) continue;

            const alreadyDone = product.demoDkp !== null && !this.refresh;
            const wantsImages = this.match && !alreadyDone;
            const wantsRealistic = this.realistic && (product.demoDkp !== null || wantsImages);
            if (!wantsImages && !wantsRealistic) {
                skipped += 1;
                continue;
            }
            if (this.limit !== undefined && considered >= this.limit) break;
            considered += 1;

            if (hint === null) {
                unmatched.push(`#${product.id} ${product.nameEn}: not a bulk demo leaf`);
                continue;
            }

            /** Realistic-only on an already-photographed product: reuse its recorded match (cached JSON). */
            if (!wantsImages && product.demoDkp !== null) {
                const detail = await client.product(product.demoDkp);
                if (detail) plans.push({ product, hint, detail, score: null, query: null, images: false });
                else unmatched.push(`#${product.id} ${product.nameEn}: dkp-${product.demoDkp} unavailable`);
                continue;
            }

            const terms = DEMO_CATEGORY_TERMS[hint.leafSlug];
            if (!terms) {
                unmatched.push(`#${product.id} ${product.nameEn}: no search terms for ${hint.leafSlug}`);
                continue;
            }
            let best: { candidate: DigikalaProduct; score: number } | null = null;
            let usedQuery: string | null = null;
            for (const query of matcher.searchQueries(hint, terms)) {
                const hits = await client.search(query);
                best = hits ? matcher.pickBestCandidate(hits, hint, terms, used) : null;
                if (best) {
                    usedQuery = query;
                    break;
                }
            }
            if (!best) {
                unmatched.push(`#${product.id} ${product.nameEn}: no Digikala hit passed the ${hint.leafSlug} gates`);
                continue;
            }
            used.add(best.candidate.id);
            const detail = (await client.product(best.candidate.id)) ?? fromSearchHit(best.candidate);
            plans.push({ product, hint, detail, score: best.score, query: usedQuery, images: true });
        }

        this.logger.info(
            `[${tenant.slug}] ${products.length} demo products · ${plans.length} matched · ${unmatched.length} unmatched · ${skipped} already done`,
        );
        for (const plan of plans) {
            const score = plan.score === null ? "realistic only" : `score ${plan.score.toFixed(1)}`;
            this.logger.info(
                `  #${plan.product.id} ${plan.product.nameEn} [${plan.hint.leafSlug}] → dkp-${plan.detail.id} ${plan.detail.titleFa.slice(0, 70)} (${score}${plan.query ? `, q="${plan.query}"` : ""})`,
            );
        }
        for (const line of unmatched) this.logger.info(`  unmatched ${line}`);
        if (this.dryRun) {
            this.logger.info(`[${tenant.slug}] dry run — nothing written.`);
            return;
        }

        /** Download outside any transaction (slow, network) — then write in short per-batch transactions. */
        const ready: Array<Plan & { files: Array<{ path: string; url: string }> }> = [];
        const maxImages = 1 + Math.min(3, Math.max(0, this.gallery));
        for (const plan of plans) {
            const files: Array<{ path: string; url: string }> = [];
            if (plan.images) {
                for (const url of plan.detail.images.slice(0, maxImages)) {
                    const path = await client.image(url);
                    if (path) files.push({ path, url });
                }
                if (files.length === 0) {
                    this.logger.warning(`  #${plan.product.id}: no image could be downloaded — left as is`);
                    continue;
                }
            }
            ready.push({ ...plan, files });
        }

        let attached = 0;
        let renamed = 0;
        let brandsCreated = false;
        for (let start = 0; start < ready.length; start += 10) {
            const batch = ready.slice(start, start + 10);
            await forEachTenant(async () => {
                const ctx = await writeContext();
                for (const plan of batch) {
                    if (plan.images) {
                        await attachImages(ctx, plan.product, plan.detail, plan.files);
                        attached += 1;
                    }
                    if (this.realistic) {
                        const result = await applyRealistic(plan.product, plan.detail, plan.hint);
                        if (result.changed) renamed += 1;
                        if (result.brandCreated) brandsCreated = true;
                    }
                }
            }, tenant.id);
        }

        const { CacheInvalidation } = await import("#services/cache_invalidation");
        const touched = ready.map((plan) => plan.product.id);
        if (touched.length > 0) await CacheInvalidation.productsChanged(tenant.id, touched);
        if (brandsCreated) await CacheInvalidation.taxonomyChanged(tenant.id);
        this.logger.success(
            `[${tenant.slug}] photos attached to ${attached} product(s)${this.realistic ? `, ${renamed} renamed/repriced` : ""}.`,
        );
    }
}

/** A bulk demo product as the command needs it (read inside the tenant's RLS context). */
interface DemoProduct {
    id: number;
    sku: string;
    type: string;
    nameEn: string;
    nameFa: string;
    regularPrice: number | null;
    salePrice: number | null;
    categorySlugs: string[];
    /** Digikala id recorded on the product's demo media, `null` when it still has placeholders. */
    demoDkp: number | null;
}

interface Plan {
    product: DemoProduct;
    hint: DemoProductHint;
    detail: DigikalaProductDetail;
    score: number | null;
    query: string | null;
    images: boolean;
}

/** Marker stored in `media.attributes.dev_demo` on every photo this command attached. */
interface DevDemoMarker {
    source: "digikala";
    product_id: number;
    image_url: string;
    position: number;
}

function fromSearchHit(hit: DigikalaProduct): DigikalaProductDetail {
    return { ...hit, images: hit.imageUrl ? [hit.imageUrl] : [], brand: null };
}

function demoMarkerOf(attributes: unknown): DevDemoMarker | null {
    const record = attributes !== null && typeof attributes === "object" ? (attributes as Record<string, unknown>) : null;
    const marker = record?.dev_demo as DevDemoMarker | undefined;
    return marker && marker.source === "digikala" && typeof marker.product_id === "number" ? marker : null;
}

/** Load every `BULK-*` product of the active tenant with names, leaf links and demo markers. */
async function loadDemoProducts(): Promise<DemoProduct[]> {
    const { currentTrx } = await import("#services/tenant_context");
    const trx = currentTrx();
    const rows = (await trx
        .from("products")
        .whereNull("deleted_at")
        .whereILike("sku", "BULK-%")
        .orderBy("id", "asc")
        .select("id", "sku", "type", "regular_price", "sale_price")) as Array<Record<string, unknown>>;
    if (rows.length === 0) return [];
    const ids = rows.map((row) => Number(row.id));

    const names = (await trx
        .from("product_translations")
        .whereIn("product_id", ids)
        .select("product_id", "locale", "name")) as Array<{
        product_id: number;
        locale: string;
        name: string;
    }>;
    const categories = (await trx
        .from("product_category_links as l")
        .join("product_category_translations as t", (join) => {
            join.on("t.category_id", "l.category_id").andOnVal("t.locale", "en");
        })
        .whereIn("l.product_id", ids)
        .select("l.product_id", "t.slug")) as Array<{ product_id: number; slug: string }>;
    const media = (await trx
        .from("product_images as i")
        .join("media as m", "m.id", "i.media_id")
        .whereIn("i.product_id", ids)
        .select("i.product_id", "m.attributes")) as Array<{ product_id: number; attributes: unknown }>;

    return rows.map((row) => {
        const id = Number(row.id);
        const name = (locale: string) => names.find((n) => Number(n.product_id) === id && n.locale === locale)?.name ?? "";
        const marker =
            media
                .filter((m) => Number(m.product_id) === id)
                .map((m) => demoMarkerOf(m.attributes))
                .find(Boolean) ?? null;
        return {
            id,
            sku: String(row.sku),
            type: String(row.type),
            nameEn: name("en"),
            nameFa: name("fa"),
            regularPrice: row.regular_price === null ? null : Number(row.regular_price),
            salePrice: row.sale_price === null ? null : Number(row.sale_price),
            categorySlugs: categories.filter((c) => Number(c.product_id) === id).map((c) => c.slug),
            demoDkp: marker?.product_id ?? null,
        };
    });
}

/** Per-batch inputs shared by every attach: the tenant's media presets. */
async function writeContext(): Promise<{ variants: VariantSpec[]; organizeByDate: boolean }> {
    const { toMediaUploadConfig } = await import("#transformers/media_settings_transformer");
    const { default: SettingsService } = await import("#services/settings_service");
    const config = toMediaUploadConfig(await new SettingsService().all("media"));
    return { variants: config.variants, organizeByDate: config.organizeByDate };
}

/**
 * Replace a product's gallery with the downloaded photos. Each photo goes through the real pipeline
 * (`ingestFile` → WebP original + variants in the bucket) unless this tenant already holds a demo
 * media row for the same Digikala image, which is reused. Old links are dropped; demo media that no
 * product references any more is deleted with its objects. Placeholder pool media is left alone.
 */
async function attachImages(
    ctx: Awaited<ReturnType<typeof writeContext>>,
    product: DemoProduct,
    detail: DigikalaProductDetail,
    files: Array<{ path: string; url: string }>,
): Promise<void> {
    const { currentTrx } = await import("#services/tenant_context");
    const { ingestFile, deleteMediaObjects } = await import("#services/media_storage");
    const { shortenTitle } = await import("#services/dev_demo_catalog/matcher");
    const trx = currentTrx();
    const now = new Date();

    const mediaIds: number[] = [];
    for (const [position, file] of files.entries()) {
        const existing = await trx
            .from("media")
            .whereRaw("attributes->'dev_demo'->>'image_url' = ?", [file.url])
            .select("id")
            .first();
        if (existing) {
            mediaIds.push(Number(existing.id));
            continue;
        }
        const filename = `digikala-${detail.id}-${position + 1}.jpg`;
        const saved = await ingestFile(file.path, { variants: ctx.variants, organizeByDate: ctx.organizeByDate, filename });
        const marker: DevDemoMarker = { source: "digikala", product_id: detail.id, image_url: file.url, position };
        const [inserted] = await trx
            .table("media")
            .returning("id")
            .insert({
                kind: "image",
                url: saved.url,
                mime: saved.mime ?? "image/webp",
                size_bytes: saved.sizeBytes,
                width: saved.width,
                height: saved.height,
                alt: shortenTitle(detail.titleFa, 200),
                title: shortenTitle(detail.titleFa, 200),
                filename,
                attributes: { variants: saved.variants, dev_demo: marker },
                created_at: now,
                updated_at: now,
            });
        mediaIds.push(Number(inserted.id));
    }

    const previous = (await trx.from("product_images").where("product_id", product.id).select("media_id")) as Array<{
        media_id: number;
    }>;
    await trx.from("product_images").where("product_id", product.id).delete();
    for (const [position, mediaId] of mediaIds.entries()) {
        await trx
            .table("product_images")
            .insert({ product_id: product.id, media_id: mediaId, position, created_at: now, updated_at: now });
    }

    for (const { media_id: mediaId } of previous) {
        if (mediaIds.includes(Number(mediaId))) continue;
        const row = await trx.from("media").where("id", mediaId).select("id", "url", "attributes").first();
        if (!row || demoMarkerOf(row.attributes) === null) continue;
        const stillUsed = await trx.from("product_images").where("media_id", mediaId).first();
        if (stillUsed) continue;
        await trx.from("media").where("id", mediaId).delete();
        await deleteMediaObjects(row);
    }
}

/** Round a Rial amount to whole thousand Toman (10,000 Rial), never below that. */
function roundRial(amount: number): number {
    return Math.max(10_000, Math.round(amount / 10_000) * 10_000);
}

/**
 * `--realistic`: overwrite the demo product's fa/en name (slug re-derived, SKU suffix kept for
 * uniqueness), brand link and prices from the matched Digikala product. Variation prices scale by the
 * same factor as the product price so a variable product keeps its spread. Writing the same match
 * twice yields the same rows (idempotent).
 */
async function applyRealistic(
    product: DemoProduct,
    detail: DigikalaProductDetail,
    hint: DemoProductHint,
): Promise<{ changed: boolean; brandCreated: boolean }> {
    const { currentTrx } = await import("#services/tenant_context");
    const { slugify } = await import("#services/slug_service");
    const matcher = await import("#services/dev_demo_catalog/matcher");
    const trx = currentTrx();
    const now = new Date();

    const names = matcher.realisticNames(detail, hint);
    const skuSlug = slugify(product.sku, "en");
    const slugFor = (name: string, locale: "fa" | "en"): string | null => {
        try {
            return `${slugify(name, locale).slice(0, 200).replace(/-+$/, "")}-${skuSlug}`;
        } catch {
            return null;
        }
    };
    for (const [locale, name] of [
        ["fa", names.fa],
        ["en", names.en],
    ] as const) {
        if (!name) continue;
        const slug = slugFor(name, locale);
        await trx
            .from("product_translations")
            .where({ product_id: product.id, locale })
            .update({ name, ...(slug ? { slug } : {}), updated_at: now });
    }

    const prices = matcher.realisticPrices(detail);
    if (prices) {
        await trx
            .from("products")
            .where("id", product.id)
            .update({ regular_price: prices.regular, sale_price: prices.sale, updated_at: now });
        const factor = product.regularPrice && product.regularPrice > 0 ? prices.regular / product.regularPrice : null;
        const variations = (await trx
            .from("product_variations")
            .where("product_id", product.id)
            .select("id", "regular_price")) as Array<{
            id: number;
            regular_price: number | string | null;
        }>;
        const saleRatio = prices.sale === null ? null : prices.sale / prices.regular;
        for (const variation of variations) {
            const base = variation.regular_price === null ? null : Number(variation.regular_price);
            const regular = base !== null && factor !== null ? roundRial(base * factor) : prices.regular;
            await trx
                .from("product_variations")
                .where("id", variation.id)
                .update({
                    regular_price: regular,
                    sale_price: saleRatio === null ? null : roundRial(regular * saleRatio),
                    updated_at: now,
                });
        }
        /** Re-runs scale from the realistic price, not the original demo one. */
        product.regularPrice = prices.regular;
    }

    let brandCreated = false;
    const brandEn = matcher.brandNameEn(detail.brand);
    if (brandEn && detail.brand) {
        const slug = `brand-${slugify(detail.brand.code, "en")}`;
        const existing = await trx.from("product_brand_translations").where({ locale: "en", slug }).select("brand_id").first();
        let brandId = existing ? Number(existing.brand_id) : null;
        if (brandId === null) {
            const [inserted] = await trx.table("product_brands").returning("id").insert({ created_at: now, updated_at: now });
            brandId = Number(inserted.id);
            await trx.table("product_brand_translations").insert([
                {
                    brand_id: brandId,
                    locale: "fa",
                    name: detail.brand.titleFa ?? brandEn,
                    slug,
                    created_at: now,
                    updated_at: now,
                },
                { brand_id: brandId, locale: "en", name: brandEn, slug, created_at: now, updated_at: now },
            ]);
            brandCreated = true;
        }
        await trx.from("product_brand_links").where("product_id", product.id).delete();
        await trx
            .table("product_brand_links")
            .insert({ product_id: product.id, brand_id: brandId, created_at: now, updated_at: now });
    }

    return { changed: true, brandCreated };
}
