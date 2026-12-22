import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import { ResourceNotFoundException, ShopperRuleException } from "#exceptions/domain_exceptions";
import InventoryItem from "#models/inventory_item";
import Product from "#models/product";
import ProductAlert from "#models/product_alert";
import ProductVariation from "#models/product_variation";
import { recordAudit } from "#services/admin_audit_log_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import { STOCK_STATUSES } from "#services/catalog/stock_availability";
import InventoryService from "#services/inventory_service";
import { scheduleProductAlerts } from "#services/product_alerts";
import { SampleDataService } from "#services/samples/sample_data_service";
import { currentTenantId, withTenantTransaction } from "#services/tenant_context";
import { adminProductAlertsView } from "#table_views/admin/product_alerts";
import { AdminProductAlertTransformer } from "#transformers/product_alert_transformer";

/** Why stock moved (`inventory_adjust`, `docs/mcp.md` §5.3); recorded in the audit payload only. */
export const INVENTORY_REASONS = ["recount", "received", "damaged", "returned", "correction"] as const;

const inventoryValidator = vine.compile(
    vine.object({
        reason: vine.enum(INVENTORY_REASONS).optional(),
        items: vine
            .array(
                vine.object({
                    variation_id: vine.number().positive().nullable(),
                    manage_stock: vine.boolean().optional(),
                    stock_quantity: vine.number().min(0).max(10_000_000).withoutDecimals().optional(),
                    /** A signed move of the tracked quantity, applied to the locked row; excludes `stock_quantity`. */
                    adjust_by: vine.number().min(-10_000_000).max(10_000_000).withoutDecimals().optional(),
                    stock_status: vine.enum(STOCK_STATUSES).optional(),
                    backorders: vine.enum(["no", "notify", "yes"] as const).optional(),
                    low_stock_threshold: vine.number().min(0).max(10_000_000).withoutDecimals().nullable().optional(),
                }),
            )
            .minLength(1)
            .maxLength(500),
    }),
);
const alertsListValidator = adminProductAlertsView.compileStrict({ defaultLimit: 20 });

function serializeInventory(row: InventoryItem) {
    return {
        id: Number(row.id),
        variation_id: row.variationId === null ? null : Number(row.variationId),
        stock_quantity: Number(row.stockQuantity ?? 0),
        manage_stock: Boolean(row.manageStock),
        backorders: row.backorders ?? "no",
        stock_status: row.stockStatus ?? "instock",
        low_stock_threshold: row.lowStockThreshold ?? null,
    };
}

/**
 * Stock editing + "who is waiting" for one product on the admin product page.
 *
 * - `GET|PATCH /admin/products/:id/inventory` — every inventory row (product-level and per
 *   variation). Quantities go through the inventory ledger (`InventoryService.setQuantity`, one
 *   `adjustment` movement per change, row-locked) so a sale racing the edit can't be lost; tracking,
 *   backorders and the low-stock threshold are plain row settings (the admin stock editor and the
 *   products list's quick edit both write through here). A row
 *   that tracks stock has no status of its own: the database derives it from the quantity and
 *   backorders, so a `stock_status` sent for one is refused (422 `E_STOCK_STATUS_DERIVED`) unless it
 *   already matches. A row that doesn't track stock takes its status directly. A row is created on
 *   first edit. Any row that comes back from sold out (a restock, a status pick, or switching stock
 *   tracking) wakes the product's back-in-stock alerts after the request commits.
 * - `GET /admin/products/:id/alerts` — the product's alert subscriptions (TableView, masked
 *   recipients) plus how many are still waiting per type.
 */
export default class ProductStockController {
    async inventory(ctx: HttpContext) {
        const product = await this.findProduct(ctx.params.id);
        const rows = await InventoryItem.query().where("product_id", Number(product.id)).orderBy("id", "asc");
        return { data: rows.map(serializeInventory) };
    }

    async updateInventory(ctx: HttpContext) {
        const product = await this.findProduct(ctx.params.id);
        const { items, reason } = await ctx.request.validateUsing(inventoryValidator);
        items.forEach((entry, index) => {
            if (entry.stock_quantity !== undefined && entry.adjust_by !== undefined) {
                throw new ShopperRuleException(
                    "E_STOCK_ADJUST_CONFLICT",
                    "Send either stock_quantity or adjust_by for an item, not both",
                    422,
                    { field: `items.${index}.adjust_by` },
                );
            }
        });
        const service = new InventoryService();
        const wasOut = new Set(
            (await InventoryItem.query().where("product_id", Number(product.id)).where("stock_status", "outofstock")).map((row) =>
                Number(row.id),
            ),
        );

        await withTenantTransaction(async (trx) => {
            for (const entry of items) {
                const variationId = entry.variation_id ?? null;
                if (variationId !== null) {
                    const variation = await ProductVariation.query({ client: trx })
                        .where("id", variationId)
                        .where("product_id", Number(product.id))
                        .whereNull("deleted_at")
                        .first();
                    if (!variation) {
                        throw new ShopperRuleException("E_VARIATION_MISMATCH", "Variation does not belong to product", 422, {
                            variation_id: variationId,
                        });
                    }
                }
                let row = await InventoryItem.query({ client: trx })
                    .where("product_id", Number(product.id))
                    .where((q) => {
                        if (variationId === null) q.whereNull("variation_id");
                        else q.where("variation_id", variationId);
                    })
                    .forUpdate()
                    .first();
                if (!row) {
                    row = await InventoryItem.create(
                        {
                            productId: product.id,
                            variationId,
                            stockQuantity: 0,
                            manageStock: entry.manage_stock ?? true,
                            backorders: "no",
                            stockStatus: "outofstock",
                        },
                        { client: trx },
                    );
                }
                row.useTransaction(trx);
                /** Tracking, backorders and the threshold land first, so the quantity below derives against them. */
                if (entry.manage_stock !== undefined) row.manageStock = entry.manage_stock;
                if (entry.backorders !== undefined) row.backorders = entry.backorders;
                if (entry.low_stock_threshold !== undefined) row.lowStockThreshold = entry.low_stock_threshold;
                if (row.$isDirty) await row.save();
                if (row.manageStock && entry.stock_quantity !== undefined) {
                    await service.setQuantity(
                        { productId: product.id, variationId },
                        entry.stock_quantity,
                        { kind: "manual", id: null },
                        trx,
                    );
                } else if (entry.adjust_by !== undefined) {
                    this.assertAdjustable(row, entry.adjust_by, variationId);
                    await service.adjustQuantity(
                        { productId: product.id, variationId },
                        entry.adjust_by,
                        { kind: "manual", id: null },
                        trx,
                    );
                } else if (!row.manageStock && entry.stock_status !== undefined) {
                    row.stockStatus = entry.stock_status;
                    await row.save();
                }
                await row.refresh();
                if (row.manageStock && entry.stock_status !== undefined && entry.stock_status !== row.stockStatus) {
                    throw new ShopperRuleException(
                        "E_STOCK_STATUS_DERIVED",
                        "Stock status follows the quantity while stock is tracked",
                        422,
                        { variation_id: variationId, stock_status: row.stockStatus },
                    );
                }
            }
            await SampleDataService.adoptEdited("product", [product.id]);
        });

        /** Derived transitions out of "sold out", whatever caused them (the ledger also announces its own). */
        const nowAvailable = await InventoryItem.query()
            .where("product_id", Number(product.id))
            .whereNot("stock_status", "outofstock")
            .select("id");
        const becameAvailable = nowAvailable.some((row) => wasOut.has(Number(row.id)));

        await CacheInvalidation.productChanged(currentTenantId(), product.id);
        if (becameAvailable) await scheduleProductAlerts([product.id]);
        await recordAudit({
            ctx,
            action: "product.inventory.update",
            entityKind: "product",
            entityId: Number(product.id),
            payload: reason === undefined ? { items } : { items, reason },
        });
        const rows = await InventoryItem.query().where("product_id", Number(product.id)).orderBy("id", "asc");
        return { data: rows.map(serializeInventory) };
    }

    async alerts(ctx: HttpContext) {
        const product = await this.findProduct(ctx.params.id);
        const parsed = await alertsListValidator.validate(ctx.request.qs());
        const builder = ProductAlert.query().where("product_id", Number(product.id));
        const { data: rows, meta } = await adminProductAlertsView.run<ProductAlert>(builder, parsed);
        const counts = (await ProductAlert.query()
            .where("product_id", Number(product.id))
            .groupBy("type", "status")
            .select("type", "status")
            .count("* as total")) as Array<ProductAlert & { $extras: { total: string | number } }>;
        const count = (type: string, status: string) =>
            counts
                .filter((row) => row.type === type && row.status === status)
                .reduce((sum, row) => sum + Number(row.$extras.total), 0);
        return {
            data: rows.map((row) => new AdminProductAlertTransformer(row).toObject()),
            meta,
            summary: {
                back_in_stock_waiting: count("back_in_stock", "active"),
                price_drop_waiting: count("price_drop", "active"),
                notified: count("back_in_stock", "fulfilled") + count("price_drop", "fulfilled"),
            },
        };
    }

    /**
     * `adjust_by` moves a tracked count only, and never below zero (checked against the row this
     * request holds `FOR UPDATE`, so the quantity cannot change between the check and the write).
     */
    private assertAdjustable(row: InventoryItem, adjustBy: number, variationId: number | null): void {
        if (!row.manageStock) {
            throw new ShopperRuleException("E_STOCK_NOT_TRACKED", "This item does not track stock", 422, {
                variation_id: variationId,
            });
        }
        const current = Number(row.stockQuantity ?? 0);
        if (current + adjustBy < 0) {
            throw new ShopperRuleException("E_STOCK_NEGATIVE", "Stock cannot go below zero", 422, {
                variation_id: variationId,
                stock_quantity: current,
            });
        }
    }

    private async findProduct(idParam: unknown): Promise<Product> {
        const id = Number(idParam);
        const product = Number.isInteger(id) ? await Product.query().where("id", id).first() : null;
        if (!product) throw new ResourceNotFoundException("Product not found");
        return product;
    }
}
