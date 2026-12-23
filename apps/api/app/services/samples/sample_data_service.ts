import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { OFFLINE_PAYMENT_METHODS } from "#enums/order_payment_status";
import { PlatformError } from "#exceptions/platform_error";
import Order from "#models/order";
import { CacheInvalidation, onCommit } from "#services/cache_invalidation";
import { listedOrders } from "#services/orders/listed_orders";
import { type EditableSampleKind, sampleFingerprints } from "#services/samples/sample_fingerprints";
import { DEFAULT_SHOP_KIND, isShopKind, SAMPLE_ORDER_SOURCE, type ShopKind } from "#services/samples/sample_kinds";
import { publishedSampleBanners, publishedSamplePhotos } from "#services/samples/sample_media";
import { samplePack } from "#services/samples/sample_packs";
import {
    deleteSampleCategories,
    deleteSampleCustomers,
    deleteSampleGroupings,
    deleteSampleMedia,
    deleteSampleOrders,
    deleteSampleProducts,
    deleteSampleReviews,
    untouchedSampleIds,
} from "#services/samples/sample_remover";
import { seedSampleRows } from "#services/samples/sample_seeder";
import { seedSampleShop } from "#services/samples/shop/seed";
import { sampleShop } from "#services/samples/shop/store";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { forEachTenant } from "#services/tenant_runner";

export type SampleState = "none" | "pending" | "ready" | "failed" | "removed";
/** What a shop-creation response says about the samples. */
export type SampleOutcome = "ready" | "pending" | "none";

/** `tenants.attributes.samples`: always written whole, because the column is merged shallowly. */
interface StoredSamples {
    kind: ShopKind;
    version: number;
    state: Exclude<SampleState, "none">;
    /** The full sample shop it was copied from (its digest); absent when the small pack was seeded. */
    shop?: string;
    /** When `state` last changed (ISO). */
    at: string;
}

export interface SampleStatus {
    state: SampleState;
    kind: ShopKind | null;
    products: number;
    orders: number;
    customers: number;
    categories: number;
    edited: number;
    /** Whether {@link SampleDataService.add} would take a request now. */
    can_add: boolean;
}

export interface SampleRemoval extends SampleStatus {
    removed: { products: number; categories: number; orders: number; customers: number };
    kept: { products: number; categories: number };
}

/** How long a shop creation waits for its samples before it answers `pending`. */
export const SAMPLE_BUDGET_MS = 4_000;
/** The fallback job waits this long, so it never starts while the request is still at work. */
const FALLBACK_DELAY_MS = 10_000;
/** A `pending` older than this lost its request and its job: reading the status queues another. */
const STALE_PENDING_MS = 60_000;
/** A `failed` this old is tried again the same way, as long as the shop still has no product. */
const RETRY_FAILED_MS = 5 * 60_000;

/** Whether nobody is working on these samples any more, so reading the status should queue the job. */
function isStranded(samples: StoredSamples | null): samples is StoredSamples {
    if (samples === null) return false;
    const age = Date.now() - Date.parse(samples.at);
    return (samples.state === "pending" && age > STALE_PENDING_MS) || (samples.state === "failed" && age > RETRY_FAILED_MS);
}

/** The answers to the signup's shop-kind questions, as the two creation routes accept them. */
export interface SampleChoice {
    shopKind?: ShopKind | null;
    withSamples?: boolean | null;
}

/**
 * The part of `tenants.attributes` a shop creation stamps inside its transaction: the `signup` keys
 * (merge them into the caller's `signup` object, `shop_kind` is kept even when samples are declined)
 * and, when samples were asked for, the pending state {@link SampleDataService.ensure} acts on.
 */
export async function sampleStamp(
    choice: SampleChoice,
): Promise<{ signup: { shop_kind: ShopKind | null }; samples: { samples?: StoredSamples } }> {
    const shopKind = choice.shopKind ?? null;
    if (!choice.withSamples) return { signup: { shop_kind: shopKind }, samples: {} };
    const kind = shopKind ?? DEFAULT_SHOP_KIND;
    const { version } = await samplePack(kind);
    return {
        signup: { shop_kind: shopKind },
        samples: { samples: { kind, version, state: "pending", at: new Date().toISOString() } },
    };
}

/** The shop's stored state; `forUpdate` makes every writer of the samples take turns until its commit. */
async function readState(
    trx: TransactionClientContract,
    tenantId: bigint,
    forUpdate = false,
): Promise<{ samples: StoredSamples | null; shopKind: ShopKind | null }> {
    /** `NO KEY`: a plain `FOR UPDATE` would block every insert that references the shop. */
    const result = await trx.rawQuery<{ rows: Array<{ attributes: Record<string, unknown> | null }> }>(
        `SELECT attributes FROM tenants WHERE id = ?${forUpdate ? " FOR NO KEY UPDATE" : ""}`,
        [String(tenantId)],
    );
    const row = result.rows[0];
    const samples = (row?.attributes?.samples ?? null) as StoredSamples | null;
    const signup = (row?.attributes?.signup ?? null) as { shop_kind?: unknown } | null;
    return { samples, shopKind: isShopKind(signup?.shop_kind) ? signup.shop_kind : null };
}

async function writeState(
    trx: TransactionClientContract,
    tenantId: bigint,
    samples: StoredSamples,
    state: StoredSamples["state"],
): Promise<void> {
    const next: StoredSamples = { ...samples, state, at: new Date().toISOString() };
    await trx
        .from("tenants")
        .where("id", String(tenantId))
        .update({ attributes: trx.raw("attributes || ?::jsonb", [JSON.stringify({ samples: next })]) });
}

async function hasProducts(trx: TransactionClientContract, tenantId: bigint): Promise<boolean> {
    return (await trx.from("products").where("tenant_id", String(tenantId)).select("id").first()) !== null;
}

/** Queues the seeding job. Never throws: the shop exists whatever happens to its samples. */
async function queueSeed(tenantId: bigint, delayMs: number): Promise<void> {
    try {
        const { default: SeedSamplesJob } = await import("#jobs/seed_samples_job");
        const dispatcher = SeedSamplesJob.dispatch({ tenantId: String(tenantId) });
        if (delayMs > 0) dispatcher.in(delayMs);
        await dispatcher;
    } catch (error) {
        logger.error({ err: error, tenant_id: String(tenantId) }, "sample seeding could not be queued");
    }
}

/**
 * Sample products, orders and customers of a new shop (`docs/samples.md`).
 *
 * {@link SampleDataService.ensure} runs after a shop creation committed; the other methods run in the
 * shop's own tenant context.
 */
export const SampleDataService = {
    /**
     * What a shop creation (and its replay) calls after its commit. Seeds a shop whose samples are
     * `pending` and answers within `budgetMs`: `ready`, `none` when the shop asked for no samples (or
     * removed them), else `pending`, with the job queued to finish or repeat the work. Never throws.
     */
    async ensure(tenantId: bigint | number, budgetMs: number = SAMPLE_BUDGET_MS): Promise<SampleOutcome> {
        const id = BigInt(tenantId);
        /** Past the budget the work goes on by itself; the job then finds the shop seeded and stops. */
        const seeding = this.seed(id).catch((error: unknown) => {
            logger.warn({ err: error, tenant_id: String(id) }, "sample seeding failed in the request; the job takes over");
            return "pending" as const;
        });
        let timer: NodeJS.Timeout | undefined;
        const outcome = await Promise.race([
            seeding,
            new Promise<"pending">((resolve) => {
                timer = setTimeout(() => resolve("pending"), budgetMs);
            }),
        ]);
        clearTimeout(timer);
        if (outcome === "pending") await queueSeed(id, FALLBACK_DELAY_MS);
        return outcome;
    },

    /**
     * Seeds one shop, once: the photos first, outside any transaction, then every row, marker and the
     * `ready` state in one transaction. Throws when it fails, leaving the shop `pending` and empty.
     * Answers `pending` when another process is at work on the same shop.
     */
    async seed(tenantId: bigint): Promise<SampleOutcome> {
        const started = Date.now();
        const [acquired, outcome] = await lock.createLock(`samples:${tenantId}`, "2m").runImmediately(async () => {
            let state: StoredSamples | null = null;
            await forEachTenant(async (id) => {
                state = (await readState(currentTrx(), id)).samples;
            }, Number(tenantId));
            const pending = state as StoredSamples | null;
            if (pending === null || pending.state === "removed") return "none" as const;
            if (pending.state === "ready") return "ready" as const;

            const { version, pack } = await samplePack(pending.kind);
            /** The full shop of the kind; a bucket without one (a test's, a fresh install's) gets the small pack. */
            const shop = await sampleShop(pending.kind);
            const [photos, banners] = shop
                ? [null, null]
                : await Promise.all([publishedSamplePhotos(pack), publishedSampleBanners(pack.key)]);
            const photosMs = Date.now() - started;
            let seeded = false;
            await forEachTenant(async (id) => {
                const trx = currentTrx();
                const { samples } = await readState(trx, id, true);
                if (samples === null || (samples.state !== "pending" && samples.state !== "failed")) return;
                const rows = shop
                    ? await seedSampleShop(trx, pending.kind, shop.snapshot)
                    : await seedSampleRows(trx, pack, photos!, banners!);
                await writeState(trx, id, { ...samples, version, ...(shop ? { shop: shop.digest } : {}) }, "ready");
                if (shop) await CacheInvalidation.collectionsChanged(id);
                await CacheInvalidation.taxonomyChanged(id);
                await CacheInvalidation.productsChanged(id, rows.productIds);
                await CacheInvalidation.customerChanged(id, null);
                seeded = true;
            }, Number(tenantId));
            /** The merchant removed the samples meanwhile. */
            if (!seeded) return "none" as const;
            logger.info(
                {
                    tenant_id: String(tenantId),
                    kind: pending.kind,
                    shop: shop?.digest ?? null,
                    photos_ms: photosMs,
                    total_ms: Date.now() - started,
                },
                "sample data seeded",
            );
            return "ready" as const;
        });
        return acquired ? outcome : "pending";
    },

    /** The job gave up: the dashboard stops waiting. */
    async markFailed(tenantId: bigint): Promise<void> {
        await forEachTenant(async (id) => {
            const trx = currentTrx();
            const { samples } = await readState(trx, id, true);
            if (samples?.state === "pending") await writeState(trx, id, samples, "failed");
        }, Number(tenantId));
    },

    /** What is still marked as a sample in the current shop. */
    async status(): Promise<SampleStatus> {
        const trx = currentTrx();
        const tenantId = currentTenantId();
        const { samples, shopKind } = await readState(trx, tenantId);
        if (samples === null) {
            const can_add = !(await hasOwnOrder());
            return { state: "none", kind: shopKind, products: 0, orders: 0, customers: 0, categories: 0, edited: 0, can_add };
        }
        const result = await trx.rawQuery<{ rows: Array<Record<"products" | "orders" | "customers" | "categories", string>> }>(
            // oxlint-disable-next-line raayti/orders-listed-scope -- joined to the markers: sample orders only
            `SELECT
                (SELECT count(*) FROM sample_records r JOIN products p ON p.id = r.entity_id AND p.deleted_at IS NULL
                  WHERE r.tenant_id = :tenantId AND r.entity_kind = 'product') AS products,
                (SELECT count(*) FROM sample_records r JOIN orders o ON o.id = r.entity_id AND o.deleted_at IS NULL
                  WHERE r.tenant_id = :tenantId AND r.entity_kind = 'order') AS orders,
                (SELECT count(*) FROM sample_records r JOIN customers c ON c.id = r.entity_id AND c.deleted_at IS NULL
                  WHERE r.tenant_id = :tenantId AND r.entity_kind = 'customer') AS customers,
                (SELECT count(*) FROM sample_records r JOIN product_categories c ON c.id = r.entity_id
                  WHERE r.tenant_id = :tenantId AND r.entity_kind = 'category') AS categories`,
            { tenantId: String(tenantId) },
        );
        const row = result.rows[0];
        const counts = {
            products: Number(row.products),
            orders: Number(row.orders),
            customers: Number(row.customers),
            categories: Number(row.categories),
        };
        let state: SampleState = samples.state;
        /** Every sample was edited or deleted by hand: nothing is left to remove. */
        if (state === "ready" && Object.values(counts).every((count) => count === 0)) state = "removed";
        if (isStranded(samples) && !(samples.state === "failed" && (await hasProducts(trx, tenantId)))) {
            /** Read again under the lock: the seed or a removal may have finished since the first read. */
            const { samples: latest } = await readState(trx, tenantId, true);
            if (isStranded(latest)) {
                await writeState(trx, tenantId, latest, "pending");
                state = "pending";
                onCommit(() => queueSeed(tenantId, 0));
            }
        }
        const can_add = isAddable(state) && !(await hasOwnOrder());
        return { state, kind: shopKind ?? samples.kind, ...counts, edited: 0, can_add };
    },

    /**
     * Asks for samples in a shop that has none: declined at first, removed since, or never arrived.
     * Leaves the shop `pending` and seeds after the commit. Refused once the shop has an order of its
     * own, whose figures sample orders would blur. Asking again while they arrive changes nothing.
     */
    async add(kind: ShopKind): Promise<{ status: SampleStatus; started: boolean }> {
        const trx = currentTrx();
        const tenantId = currentTenantId();
        const { samples } = await readState(trx, tenantId, true);
        const before = await this.status();
        if (before.state === "pending") return { status: before, started: false };
        if (!isAddable(before.state)) throw new PlatformError(409, "E_SAMPLES_PRESENT", "The shop already has samples");
        if (!before.can_add) throw new PlatformError(409, "E_SAMPLES_ORDERS", "The shop has orders of its own");
        /** The last round's leftovers (its banners, for one) go before the next one arrives. */
        if (samples?.state === "ready") await this.remove();
        const { version } = await samplePack(kind);
        await writeState(trx, tenantId, { kind, version, state: "pending", at: new Date().toISOString() }, "pending");
        onCommit(async () => {
            void this.ensure(tenantId);
        });
        return { status: { ...(await this.status()), kind }, started: true };
    },

    /**
     * Removes everything still marked, for good: orders, customers, products with their stock, cart
     * lines and photos, and the emptied categories. An item the merchant edited, or one a real order or
     * invoice points at, stays and is theirs. Runs in the caller's transaction. The photo files are
     * shared by every shop and stay in the bucket. Safe to repeat.
     */
    async remove(): Promise<SampleRemoval> {
        const trx = currentTrx();
        const tenantId = currentTenantId();
        const { samples } = await readState(trx, tenantId, true);
        const removed = { products: 0, categories: 0, orders: 0, customers: 0 };
        const kept = { products: 0, categories: 0 };
        if (samples === null || samples.state === "removed") return { ...(await this.status()), removed, kept };

        removed.orders = await deleteSampleOrders();
        const customers = await deleteSampleCustomers();
        const products = await deleteSampleProducts();
        const categories = await deleteSampleCategories();
        await deleteSampleGroupings();
        await deleteSampleMedia();
        /** Of the products that stay. */
        await deleteSampleReviews();
        removed.customers = customers.length;
        removed.products = products.deleted.length;
        removed.categories = categories.deleted.length;
        kept.products = products.kept;
        kept.categories = categories.kept;
        await trx.from("sample_records").where("tenant_id", String(currentTenantId())).delete();
        /** A draft nobody touched is a copy of the starter home: the next visit starts from the defaults. */
        await trx
            .from("storefront_designs")
            .where("tenant_id", String(currentTenantId()))
            .whereNull("published_version_id")
            .where("draft_revision", 0)
            .delete();
        await writeState(trx, tenantId, samples, "removed");

        await CacheInvalidation.taxonomyChanged(tenantId);
        await CacheInvalidation.productsChanged(tenantId, products.deleted);
        await CacheInvalidation.collectionsChanged(tenantId);
        await CacheInvalidation.customerChanged(tenantId, null);
        return { ...(await this.status()), removed, kept };
    },

    /**
     * Call inside an admin write, after its rows are saved: the items among `ids` that no longer match
     * their fingerprint become the merchant's own (the marker goes). Costs one indexed read when none
     * of them is a sample. Returns the adopted ids.
     */
    async adoptEdited(kind: EditableSampleKind, ids: ReadonlyArray<number | bigint | string>): Promise<number[]> {
        if (ids.length === 0) return [];
        const { edited } = await untouchedSampleIds(kind, ids.map(Number));
        if (edited.length > 0) {
            await currentTrx()
                .from("sample_records")
                .where("tenant_id", String(currentTenantId()))
                .where("entity_kind", kind)
                .whereIn("entity_id", edited.map(String))
                .delete();
            if (kind === "product") {
                await deleteSampleReviews(edited);
                /** The starter home leaves with the last sample product. */
                await CacheInvalidation.refsChanged(currentTenantId());
            }
        }
        return edited;
    },

    /**
     * Runs a write that changes sample products without the merchant editing them (deleting a category
     * unlinks its products) and takes the untouched ones' fingerprints again.
     */
    async keepingUntouched<T>(productIds: readonly number[], write: () => Promise<T>): Promise<T> {
        const { untouched } = productIds.length === 0 ? { untouched: [] } : await untouchedSampleIds("product", productIds);
        const result = await write();
        for (const [id, fingerprint] of await sampleFingerprints("product", untouched)) {
            await currentTrx()
                .from("sample_records")
                .where("tenant_id", String(currentTenantId()))
                .where({ entity_kind: "product", entity_id: String(id) })
                .update({ fingerprint });
        }
        return result;
    },

    /** {@link SampleDataService.keepingUntouched} for deleting a category, brand, tag or attribute: its products only lose the link. */
    async deletingLinked<T>(
        table: "product_category_links" | "product_brand_links" | "product_tag_links" | "product_attribute_links",
        column: "category_id" | "brand_id" | "tag_id" | "attribute_id",
        id: number,
        write: () => Promise<T>,
    ): Promise<T> {
        const links = (await currentTrx().from(table).where(column, String(id)).select("product_id")) as Array<{
            product_id: string | number;
        }>;
        return this.keepingUntouched([...new Set(links.map((link) => Number(link.product_id)))], write);
    },

    /** The same for deleting a product for good: the ones that recommend it only lose the recommendation. */
    async deletingRelated<T>(productId: number, write: () => Promise<T>): Promise<T> {
        const result = await currentTrx().rawQuery<{ rows: Array<{ id: string | number }> }>(
            `SELECT product_id AS id FROM product_cross_sells WHERE related_product_id = ?
             UNION SELECT product_id FROM product_upsells WHERE related_product_id = ?`,
            [productId, productId],
        );
        return this.keepingUntouched(
            result.rows.map((row) => Number(row.id)),
            write,
        );
    },

    /** Whether the current shop still has a sample order or customer to retire. */
    async hasPeople(): Promise<boolean> {
        const row = await currentTrx()
            .from("sample_records")
            .where("tenant_id", String(currentTenantId()))
            .whereIn("entity_kind", ["order", "customer"])
            .select("id")
            .first();
        return row !== null && row !== undefined;
    },

    /**
     * The first real order retires the sample orders and customers, so the shop's numbers are its own
     * from then on. Sample products stay: the merchant decides. Real means placed by a shopper, and
     * paid or to be paid by hand; an abandoned online payment or an order the staff typed in does not
     * count. Returns whether anything was retired.
     */
    async retireOrders(): Promise<boolean> {
        const trx = currentTrx();
        const tenantId = currentTenantId();
        const { samples } = await readState(trx, tenantId, true);
        if (samples === null || !(await this.hasPeople()) || !(await hasRealOrder())) return false;
        const orders = await deleteSampleOrders();
        const customers = await deleteSampleCustomers();
        await CacheInvalidation.customerChanged(tenantId, null);
        logger.info({ tenant_id: String(tenantId), orders, customers: customers.length }, "sample orders retired");
        return true;
    },
};

function isAddable(state: SampleState): boolean {
    return state === "none" || state === "removed" || state === "failed";
}

/** Whether the shop has an order that is not a sample, whoever placed it; drafts are not orders yet. */
async function hasOwnOrder(): Promise<boolean> {
    const order = await Order.query()
        .apply(listedOrders)
        .whereNot("created_via", SAMPLE_ORDER_SOURCE)
        .whereNull("deleted_at")
        .whereNot("status", "draft")
        .select("id")
        .first();
    return order !== null;
}

/** The rule of `#services/notifications/order_attention` as one statement, on orders a shopper placed. */
async function hasRealOrder(): Promise<boolean> {
    const order = await Order.query()
        .apply(listedOrders)
        .whereNotIn("created_via", [SAMPLE_ORDER_SOURCE, "admin", "import"])
        .where("placed_by_staff", false)
        .whereNull("deleted_at")
        .whereNotIn("status", ["draft", "cancelled", "failed"])
        .where((money) => {
            money
                .whereNotNull("date_paid_at")
                .orWhereIn("status", ["processing", "completed"])
                .orWhereIn("payment_method_code_snapshot", Object.keys(OFFLINE_PAYMENT_METHODS));
        })
        .select("id")
        .first();
    return order !== null;
}
