import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

import type { DemoShopPreset } from "#services/dev_demo_shop/shops";

/**
 * **LOCAL DEVELOPMENT ONLY.** Build a focused, realistic demo shop from one department of a public
 * Digikala-family site, so a real customer shop can be looked at end to end (storefront + admin).
 *
 * Two phases:
 *
 * 1. **Fetch** (`#services/dev_demo_shop/crawler`): pick ~`--count` popular in-stock products spread
 *    over the department's categories and archive everything the source exposes for each (product
 *    JSON, reviews, Q&A, brand, images, listing facets) in the cache outside the repo, plus a per-shop
 *    `manifest.json`. Adaptive, polite fetching through the shared `CrawlFetcher`.
 * 2. **Import** (`#services/dev_demo_shop/importer`): create or reuse the shop's tenant (provisioning
 *    service), mirror the category tree, then write brands, products (fa/en, gallery through the
 *    media pipeline, description, grouped specs, key features, warranty, variations with colour
 *    swatches, stock, tags, related links) and anonymized reviews, plus demo orders.
 *
 * Boundaries: refuses to run in production; never wired into seeders, CI, Docker, spin or deploys;
 * the cache must be outside the checkout; anonymous read-only GETs; reviewers are anonymized.
 *
 *   node ace dev:demo-shop --slug=electro --count=500
 *   node ace dev:demo-shop --slug=electro --dry-run
 *   node ace dev:demo-shop --slug=aurora --replace-catalog
 *   node ace dev:demo-shop --slug=homeware --category=home-and-kitchen --name="خانه نو" --count=200
 */
export default class DevDemoShop extends BaseCommand {
    static commandName = "dev:demo-shop";
    static description = "LOCAL DEV ONLY — build a realistic demo shop from one Digikala-family department";

    static options: CommandOptions = {
        startApp: true,
    };

    /** Test seam: Japa swaps in a fixture-serving fetch so the suite never touches the network. */
    static fetchImpl: typeof fetch | null = null;
    /** Test seam: register extra presets (fixture departments) without touching the real ones. */
    static extraPresets: Record<string, DemoShopPreset> = {};

    @flags.string({ description: "Shop slug (a preset: electro, aurora, mehr, kasra — or a new slug with --category)." })
    declare slug: string;

    @flags.string({ description: "Source department code (required for a slug without a preset)." })
    declare category?: string;

    @flags.string({ description: "Shop display name (Persian) for a slug without a preset." })
    declare name?: string;

    @flags.number({ description: "Products to import.", default: 500 })
    declare count: number;

    @flags.number({ description: "Stop after N products (partial / test runs)." })
    declare limit?: number;

    @flags.boolean({
        description: "Plan only: fetch listings, print the category split and counts, write nothing.",
        default: false,
    })
    declare dryRun: boolean;

    @flags.boolean({ description: "Fetch and archive only; skip the database import.", default: false })
    declare fetchOnly: boolean;

    @flags.boolean({ description: "Ignore cached responses (refetch) and re-import products already imported.", default: false })
    declare refresh: boolean;

    @flags.boolean({ description: "Re-import products already in the shop, from the cache (no refetch).", default: false })
    declare reimport: boolean;

    @flags.boolean({ description: "Skip reviews and questions.", default: false })
    declare skipReviews: boolean;

    @flags.boolean({ description: "Skip the demo orders.", default: false })
    declare skipOrders: boolean;

    @flags.boolean({
        description:
            "Only (re)seed review votes for the shop's already-imported reviews from the cached source tallies; imports nothing else.",
        default: false,
    })
    declare votesOnly: boolean;

    @flags.boolean({
        description: "Remove the tenant's old bulk demo catalog (BULK-* products, their orders/reviews/media) before importing.",
        default: false,
    })
    declare replaceCatalog: boolean;

    @flags.number({ description: "Demo orders to create over the last 90 days.", default: 200 })
    declare orders: number;

    @flags.number({ description: "API requests in flight.", default: 4 })
    declare concurrency: number;

    @flags.number({ description: "API requests per second (token bucket).", default: 3 })
    declare rps: number;

    @flags.number({ description: "Image downloads in flight (CDN pool, no delay).", default: 8 })
    declare imageConcurrency: number;

    @flags.number({ description: "Legacy: minimum ms between API requests (overrides --rps when set)." })
    declare delay?: number;

    @flags.number({ description: "Gallery images imported per product (main included).", default: 12 })
    declare gallery: number;

    @flags.string({ description: "Cache directory (must be outside the repository)." })
    declare cacheDir?: string;

    async run() {
        const { default: app } = await import("@adonisjs/core/services/app");
        const guard = await import("#services/dev_demo_catalog/guard");
        let cacheDir: string;
        try {
            guard.assertDemoCatalogAllowed(guard.demoGuardEnv(app.inProduction), DevDemoShop.commandName);
            cacheDir = guard.assertCacheOutsideRepo(
                this.cacheDir || guard.defaultDemoCacheDir(),
                guard.checkoutRoot(app.makePath("../..")),
            );
        } catch (error) {
            return this.fail((error as Error).message);
        }
        if (!this.slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(this.slug))
            return this.fail("--slug is required (lowercase letters, digits, dashes).");

        const isTest = app.nodeEnvironment === "test";
        const { CrawlFetcher } = await import("#services/dev_demo_catalog/fetcher");
        const rps = this.delay !== undefined ? (this.delay > 0 ? 1000 / this.delay : Number.POSITIVE_INFINITY) : this.rps;
        const fetcher = new CrawlFetcher({
            cacheDir,
            refresh: this.refresh,
            fetchImpl: DevDemoShop.fetchImpl ?? undefined,
            sleep: isTest ? async () => {} : undefined,
            api: {
                concurrency: Math.max(1, this.concurrency),
                rps: isTest ? Number.POSITIVE_INFINITY : Math.min(10, Math.max(0.2, rps)),
            },
            cdn: { concurrency: Math.max(1, this.imageConcurrency), rps: Number.POSITIVE_INFINITY },
            onFailure: (message) => this.logger.warning(`skip: ${message}`),
            onEvent: (message) => this.logger.info(`fetcher: ${message}`),
        });

        const preset = await this.resolvePreset(fetcher);
        if (!preset) return;
        this.logger.info(
            `Shop "${preset.slug}" (${preset.name.fa} / ${preset.name.en}) from ${preset.source}:${preset.department} · cache ${cacheDir}`,
        );

        const { crawlShop, writeManifest } = await import("#services/dev_demo_shop/crawler");
        const source = await this.sourceFor(preset, fetcher);
        const { rootQuotas } = await import("#services/dev_demo_shop/shops");

        if (this.dryRun) {
            const quotas = rootQuotas(preset.roots, this.count);
            for (const root of preset.roots) {
                const listing = await source.listing(root.code, 1);
                this.logger.info(
                    `  ${root.code.padEnd(28)} ${String(quotas.get(root.code) ?? 0).padStart(4)} products · ${listing?.totalItems ?? "?"} in source · "${listing?.titleFa ?? "?"}" · ${listing?.facets.length ?? 0} facets`,
                );
            }
            this.logger.info(
                `Dry run: ${this.count} products planned over ${preset.roots.length} categories — nothing written to the database or bucket.`,
            );
            this.logStats(fetcher);
            return;
        }

        const crawled = await crawlShop(fetcher, source, {
            preset,
            count: this.count,
            limit: this.limit,
            skipReviews: this.skipReviews || preset.ownReviews === true,
            gallery: Math.max(1, this.gallery),
            expertImages: 6,
            productConcurrency: Math.max(2, this.concurrency * 2),
            onProgress: (message) => this.logger.info(message),
        });
        const { withOwnReviews } = await import("#services/dev_demo_shop/own_reviews");
        const result = preset.ownReviews ? withOwnReviews(crawled, preset.department) : crawled;
        const manifestPath = await writeManifest(fetcher, preset, result);
        this.logger.info(
            `Fetched ${result.products.length} products in ${Math.round(result.seconds)}s · manifest ${manifestPath}`,
        );
        for (const root of result.roots) this.logger.info(`  ${root.code.padEnd(28)} ${root.picked}/${root.quota}`);
        this.logStats(fetcher);
        if (result.halted) {
            this.logger.warning(
                "The source kept blocking requests — stopped early. Re-run later: everything fetched so far is cached.",
            );
            this.exitCode = 2;
        }
        if (this.fetchOnly) return;

        if (this.votesOnly) {
            const { existingTenantId, seedReviewVotes } = await import("#services/dev_demo_shop/importer");
            const tenantId = await existingTenantId(preset.slug);
            if (tenantId === null) return this.fail(`No shop "${preset.slug}" yet — import it first.`);
            const votes = await seedReviewVotes(tenantId, result, (message) => this.logger.info(message));
            this.logger.success(`[${preset.slug}] tenant #${tenantId}: ${votes} review votes.`);
            return;
        }

        const { importShop } = await import("#services/dev_demo_shop/importer");
        const summary = await importShop({
            preset,
            crawl: result,
            refresh: this.refresh || this.reimport,
            replaceCatalog: this.replaceCatalog,
            orders: this.skipOrders ? 0 : this.orders,
            gallery: Math.max(1, this.gallery),
            log: (message) => this.logger.info(message),
        });
        this.logger.success(
            `[${preset.slug}] tenant #${summary.tenantId}: ${summary.productsImported} products imported (${summary.productsSkipped} already there, ${summary.productsFailed} failed), ${summary.variations} variations, ${summary.images} images, ${summary.reviews} reviews, ${summary.categories} categories, ${summary.brands} brands, ${summary.tags} tags, ${summary.orders} orders, ${summary.reviewVotes} review votes.`,
        );
        /** A curated home from the imported catalog; a shop whose home already has banner slides keeps them. */
        const { seedDemoBanners } = await import("#services/dev_demo_shop/demo_banners");
        const banners = await seedDemoBanners(Number(summary.tenantId));
        if (!banners.skipped) this.logger.info(`[${preset.slug}] ${banners.created} home banners generated.`);
        /** The bell and notifications page, from the orders, stock and reviews just imported. */
        const { seedDemoNotifications } = await import("#services/dev_demo_shop/demo_notifications");
        const notifications = await seedDemoNotifications(Number(summary.tenantId));
        if (!notifications.skipped) this.logger.info(`[${preset.slug}] ${notifications.created} notifications seeded.`);
    }

    private logStats(fetcher: import("#services/dev_demo_catalog/fetcher").CrawlFetcher): void {
        const s = fetcher.stats;
        this.logger.info(
            `Requests: ${s.network} network (${fetcher.requestsPerSecond().toFixed(2)} req/s), ${s.cached} from cache, ${s.failed} skipped, ${s.blocked} blocked, ${s.backoffs} back-offs.`,
        );
    }

    private fail(message: string): void {
        this.logger.error(message);
        this.exitCode = 1;
    }

    /** The preset for `--slug`, or one built from `--category`'s child categories. */
    private async resolvePreset(
        fetcher: import("#services/dev_demo_catalog/fetcher").CrawlFetcher,
    ): Promise<DemoShopPreset | null> {
        const { DEMO_SHOPS } = await import("#services/dev_demo_shop/shops");
        const known = DevDemoShop.extraPresets[this.slug] ?? DEMO_SHOPS[this.slug];
        if (known) {
            if (this.category && this.category !== known.department) {
                this.fail(`--category=${this.category} does not match the "${this.slug}" preset (${known.department}).`);
                return null;
            }
            return this.name ? { ...known, name: { fa: this.name, en: known.name.en } } : known;
        }
        if (!this.category) {
            this.fail(`No preset for "${this.slug}" — pass --category=<department code> (and --name) to build one.`);
            return null;
        }
        const { DigikalaShopSource } = await import("#services/dev_demo_shop/source_digikala");
        const children = await new DigikalaShopSource(fetcher).categoryContainer(this.category);
        if (!children || children.length === 0) {
            this.fail(`Department "${this.category}" has no child categories on the source (or the request failed).`);
            return null;
        }
        const { titleCaseFromCode } = await import("#services/dev_demo_shop/importer_helpers");
        const name = this.name ?? titleCaseFromCode(this.slug);
        return {
            slug: this.slug,
            source: "digikala",
            department: this.category,
            name: { fa: name, en: titleCaseFromCode(this.slug) },
            tagline: { fa: "", en: "" },
            about: { fa: "", en: "" },
            ownerEmail: `admin@${this.slug}.raayti.dev`,
            provision: true,
            palette: {},
            roots: children.map((child) => ({ code: child.code, titleEn: titleCaseFromCode(child.code), weight: 1 })),
        };
    }

    private async sourceFor(
        preset: DemoShopPreset,
        fetcher: import("#services/dev_demo_catalog/fetcher").CrawlFetcher,
    ): Promise<import("#services/dev_demo_shop/crawler").ShopSource> {
        if (preset.source === "digistyle") {
            const { DigistyleShopSource } = await import("#services/dev_demo_shop/source_digistyle");
            return new DigistyleShopSource(fetcher);
        }
        const { DigikalaShopSource } = await import("#services/dev_demo_shop/source_digikala");
        return new DigikalaShopSource(fetcher);
    }
}
