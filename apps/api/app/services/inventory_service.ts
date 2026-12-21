import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import InventoryItem from "#models/inventory_item";
import InventoryMovement from "#models/inventory_movement";
import ProductTranslation from "#models/product_translation";
import ProductVariation from "#models/product_variation";
import { CacheInvalidation } from "#services/cache_invalidation";
import { isPubliclyVisibleQuantity } from "#services/catalog/public_stock";
import { recordInventoryMovement, recordInventoryOversellAttempt } from "#services/metrics/domain_metrics";
import { notifyAdmins } from "#services/notifications/admin_notifier";
import { scheduleProductAlerts } from "#services/product_alerts";
import { withTenantTransaction } from "#services/tenant_context";

/** Source-system that triggered an inventory movement; recorded on the ledger row. */
export type InventoryRefKind = "order" | "refund" | "manual";

/** Discriminator for `inventory_movements.kind`. */
export type InventoryMovementKind = "sale" | "return" | "restock" | "adjustment" | "reservation" | "release";

export interface InventoryRef {
    kind: InventoryRefKind;
    id: bigint | number | null;
}

export interface InventoryTarget {
    productId: bigint | number;
    variationId?: bigint | number | null;
}

export interface InventorySnapshot {
    stock: number;
    status: "instock" | "outofstock" | "onbackorder";
    manageStock: boolean;
}

/**
 * Concurrency-safe inventory ledger. Every reserve/release/decrement/increment writes one row to
 * `inventory_movements` AND mutates the matching `inventory_items.stock_quantity` inside a single
 * `withTenantTransaction()` that locks the row with `SELECT … FOR UPDATE`. Two concurrent reserves on the
 * same product/variation serialize cleanly — no double-spend.
 *
 * `manage_stock=false` makes every mutation a no-op (still snapshot-able). `backorders='no'`
 * refuses any decrement that would drive `stock_quantity` below 0.
 *
 * When the target variation row has `manage_stock_mode='parent'`, the resolver walks up to the
 * parent product's inventory row and operates there instead — the variation defers stock to its
 * parent (e.g. a clothing item with one-stock-pool-per-style).
 */
export default class InventoryService {
    async reserve(target: InventoryTarget, quantity: number, ref: InventoryRef, trx?: TransactionClientContract): Promise<void> {
        await this.mutate(target, "reservation", -Math.abs(quantity), ref, trx);
    }

    async release(target: InventoryTarget, quantity: number, ref: InventoryRef, trx?: TransactionClientContract): Promise<void> {
        await this.mutate(target, "release", Math.abs(quantity), ref, trx);
    }

    async decrement(
        target: InventoryTarget,
        quantity: number,
        ref: InventoryRef,
        trx?: TransactionClientContract,
    ): Promise<void> {
        await this.mutate(target, "sale", -Math.abs(quantity), ref, trx);
    }

    async increment(
        target: InventoryTarget,
        quantity: number,
        ref: InventoryRef,
        trx?: TransactionClientContract,
    ): Promise<void> {
        await this.mutate(target, "restock", Math.abs(quantity), ref, trx);
    }

    /**
     * Set the tracked quantity to an absolute value (the admin stock editor): locks the row, records
     * the difference as one `adjustment` movement, and recomputes the stock status. A no-op when the
     * quantity is unchanged or the row does not track stock.
     */
    async setQuantity(
        target: InventoryTarget,
        quantity: number,
        ref: InventoryRef,
        trx?: TransactionClientContract,
    ): Promise<void> {
        await this.mutate(target, "adjustment", (current) => Math.max(0, Math.trunc(quantity)) - current, ref, trx);
    }

    /**
     * Move the tracked quantity by a signed amount (`adjust_by`, `docs/mcp.md` §4.7): locks the row,
     * computes the new quantity from the locked value (so a sale racing the edit is never lost), and
     * records one `adjustment` movement. A move below zero is refused with
     * {@link InsufficientStockError} whatever the backorder setting (an admin count is never
     * negative). A no-op for `0` or a row that does not track stock.
     */
    async adjustQuantity(
        target: InventoryTarget,
        delta: number,
        ref: InventoryRef,
        trx?: TransactionClientContract,
    ): Promise<void> {
        const step = Math.trunc(delta);
        await this.mutate(
            target,
            "adjustment",
            (current) => {
                if (current + step < 0) throw new InsufficientStockError(target, current, Math.abs(step));
                return step;
            },
            ref,
            trx,
        );
    }

    async snapshot(target: InventoryTarget): Promise<InventorySnapshot> {
        const item = await this.resolveItem(target);
        if (!item) {
            return { stock: 0, status: "outofstock", manageStock: false };
        }
        return {
            stock: item.stockQuantity,
            status: item.stockStatus as InventorySnapshot["status"],
            manageStock: item.manageStock,
        };
    }

    private async resolveItem(target: InventoryTarget) {
        let variationId = target.variationId ?? null;
        if (variationId !== null) {
            const variationRow = await ProductVariation.query().where("id", String(variationId)).first();
            if (variationRow?.manageStockMode === "parent") {
                variationId = null;
            }
        }
        return InventoryItem.query()
            .where("product_id", String(target.productId))
            .where((q) => {
                if (variationId === null) q.whereNull("variation_id");
                else q.where("variation_id", String(variationId));
            })
            .first();
    }

    private async mutate(
        target: InventoryTarget,
        kind: InventoryMovementKind,
        deltaOrFn: number | ((currentStock: number) => number),
        ref: InventoryRef,
        externalTrx?: TransactionClientContract,
    ) {
        /**
         * When the caller already owns a transaction (e.g. the order finalizer wrapping the entire
         * draft → pending flow) the mutation joins it so a rollback unwinds the stock change. With
         * no caller trx the service opens its own — the original single-op contract.
         */
        let crossedLowStock: { productId: bigint | number; stock: number; threshold: number } | null = null;
        let backInStock: bigint | number | null = null;
        let usedTrx: TransactionClientContract | undefined;
        const run = async (trx: TransactionClientContract): Promise<void> => {
            usedTrx = trx;
            const item = await this.resolveItemForUpdate(target, trx);
            if (!item) {
                throw new InventoryItemMissingError(target);
            }

            if (!item.manageStock) {
                return;
            }

            const previousStock = item.stockQuantity;
            const previousStatus = item.stockStatus;
            const delta = typeof deltaOrFn === "function" ? deltaOrFn(item.stockQuantity) : deltaOrFn;
            if (typeof deltaOrFn === "function" && delta === 0) return;
            const nextStock = item.stockQuantity + delta;
            if (nextStock < 0 && item.backorders === "no" && delta < 0) {
                recordInventoryOversellAttempt();
                throw new InsufficientStockError(target, item.stockQuantity, Math.abs(delta));
            }

            item.useTransaction(trx);
            item.stockQuantity = nextStock;
            await item.save();
            /** The database derives the status from the new quantity (`inventory_items_derive_status`); read it back. */
            await item.refresh();

            /**
             * The storefront caches product payloads that carry `stock_status` and the public "only N
             * left" count, so a movement that changes either busts them (after commit). Quantity-only
             * moves above the public threshold change nothing a shopper sees and bust nothing; the
             * cart and checkout always re-read live stock.
             */
            await CacheInvalidation.stockChanged(
                item.tenantId,
                item.productId,
                {
                    statusFlipped: previousStatus !== item.stockStatus,
                    lowStockVisible: isPubliclyVisibleQuantity(previousStock) || isPubliclyVisibleQuantity(nextStock),
                },
                trx,
            );

            const movement = new InventoryMovement();
            movement.useTransaction(trx);
            movement.inventoryItemId = item.id;
            movement.kind = kind;
            movement.quantityDelta = delta;
            movement.refKind = ref.kind;
            movement.refId = ref.id ?? null;
            await movement.save();
            recordInventoryMovement(kind);

            /** A variant coming back from sold out wakes the shoppers waiting on it (back-in-stock alerts). */
            if (previousStatus === "outofstock" && item.stockStatus !== "outofstock") backInStock = item.productId;

            /** Only the downward crossing notifies — a sale that keeps an already-low item low doesn't. */
            const threshold = item.lowStockThreshold;
            if (delta < 0 && threshold !== null && previousStock > threshold && nextStock <= threshold) {
                crossedLowStock = { productId: item.productId, stock: nextStock, threshold };
            }
        };

        if (externalTrx) {
            await run(externalTrx);
        } else {
            await withTenantTransaction(run);
        }

        if (crossedLowStock !== null) await this.notifyLowStock(crossedLowStock);
        if (backInStock !== null) await scheduleProductAlerts([backInStock], usedTrx);
    }

    /**
     * Bell notification for every admin when an item drops to its low-stock threshold. Deduped per
     * product while an earlier low-stock notification is still unread, so a busy sale day doesn't
     * flood the bell.
     */
    private async notifyLowStock(input: { productId: bigint | number; stock: number; threshold: number }) {
        const translations = await ProductTranslation.query()
            .where("product_id", String(input.productId))
            .select("locale", "name");
        const name = translations.find((t) => t.locale === "fa")?.name ?? translations[0]?.name ?? `#${input.productId}`;
        await notifyAdmins({
            type: "product.low_stock",
            titleKey: "notifications.low_stock.title",
            bodyKey: "notifications.low_stock.body",
            params: { product: name, stock: input.stock, threshold: input.threshold },
            entityKind: "product",
            entityId: input.productId,
            dedupeKey: `low_stock:product:${input.productId}`,
        });
    }

    private async resolveItemForUpdate(target: InventoryTarget, trx: TransactionClientContract) {
        let variationId = target.variationId ?? null;
        if (variationId !== null) {
            const variationRow = await trx.from("product_variations").where("id", String(variationId)).first();
            if (variationRow?.manage_stock_mode === "parent") {
                variationId = null;
            }
        }
        const item = await InventoryItem.query({ client: trx })
            .where("product_id", String(target.productId))
            .where((q) => {
                if (variationId === null) q.whereNull("variation_id");
                else q.where("variation_id", String(variationId));
            })
            .forUpdate()
            .first();
        return item ?? null;
    }
}

/** Thrown by every mutation when no row matches the target. Lives here so tests can `instanceof`. */
export class InventoryItemMissingError extends Error {
    constructor(readonly target: InventoryTarget) {
        super(`No inventory_items row for product=${target.productId} variation=${target.variationId ?? "null"}`);
        this.name = "InventoryItemMissingError";
    }
}

/** Thrown when a decrement would drive stock below zero while `backorders='no'`. */
export class InsufficientStockError extends Error {
    constructor(
        readonly target: InventoryTarget,
        available: number,
        requested: number,
    ) {
        super(
            `Insufficient stock for product=${target.productId} variation=${target.variationId ?? "null"}: available=${available}, requested=${requested}`,
        );
        this.name = "InsufficientStockError";
    }
}
