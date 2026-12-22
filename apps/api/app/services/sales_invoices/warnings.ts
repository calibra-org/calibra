import { wholeTomanPrice } from "@raayti/invoicing";

import PaymentGateway from "#models/payment_gateway";
import Product from "#models/product";
import ProductVariation from "#models/product_variation";
import { type InventoryRowLike, summarizeInventory } from "#services/cart_line_availability";
import { preloadDeals } from "#services/merchandising/deal_rules";
import { paymentAdapterRegistry } from "#services/payment_adapter_registry";
import { resolvePrice } from "#services/price_resolver";
import type { LineContent } from "#services/sales_invoices/document_view";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * What the shop should know before sending or while a document is open (`docs/invoices.md` §2.1,
 * §5.1 `warnings`). Row warnings come from the live catalog: a product row is **unavailable** when
 * its product was deleted, trashed or unpublished, or its variation vanished; the customer cannot
 * pay such a row (the editor offers to turn it into a custom row). Stock and price warnings only
 * inform the shop: stock is checked again at the pay click, and the shop sets the price.
 */

export const SALES_INVOICE_LINE_WARNINGS = [
    "out_of_stock",
    "insufficient_stock",
    "product_deleted",
    "variation_deleted",
    "unpublished",
    "price_changed",
] as const;
export type SalesInvoiceLineWarning = (typeof SALES_INVOICE_LINE_WARNINGS)[number];

/** Document-level warnings. `sms_unavailable` is answered by the send sheet (slice S4). */
export const SALES_INVOICE_DOCUMENT_WARNINGS = ["no_gateway", "sms_unavailable"] as const;
export type SalesInvoiceDocumentWarning = (typeof SALES_INVOICE_DOCUMENT_WARNINGS)[number];

/** The row warnings that make a product row unpayable (and block a first send). */
export const UNAVAILABLE_LINE_WARNINGS: ReadonlySet<SalesInvoiceLineWarning> = new Set([
    "product_deleted",
    "variation_deleted",
    "unpublished",
]);

/** One warning: a row's (with its `position`) or the document's. */
export interface SalesInvoiceWarning {
    code: SalesInvoiceLineWarning | SalesInvoiceDocumentWarning;
    /** The row's position; absent for a document warning. */
    line?: number;
    /** `price_changed`: today's effective catalog price. */
    current_price?: number;
}

function key(productId: number, variationId: number | null): string {
    return `${productId}:${variationId ?? "-"}`;
}

/** The warnings of each product row, in row order (`line` = position). Custom rows have none. */
export async function lineWarnings(lines: readonly LineContent[]): Promise<SalesInvoiceWarning[]> {
    const productIds = [
        ...new Set(lines.flatMap((line) => (line.kind === "product" && line.productId !== null ? [line.productId] : []))),
    ];
    const variationIds = [
        ...new Set(lines.flatMap((line) => (line.kind === "product" && line.variationId !== null ? [line.variationId] : []))),
    ];
    const products = new Map<number, Product>();
    const variations = new Map<number, ProductVariation>();
    const inventory = new Map<string, InventoryRowLike[]>();
    if (productIds.length > 0) {
        for (const product of await Product.query().whereIn("id", productIds).preload("deals", preloadDeals)) {
            products.set(Number(product.id), product);
        }
        const rows = (await currentTrx()
            .from("inventory_items")
            .whereIn("product_id", productIds)
            .select(
                "product_id",
                "variation_id",
                "stock_quantity",
                "manage_stock",
                "backorders",
                "stock_status",
            )) as InventoryRowLike[];
        for (const row of rows) {
            const rowKey = key(Number(row.product_id), row.variation_id === null ? null : Number(row.variation_id));
            inventory.set(rowKey, [...(inventory.get(rowKey) ?? []), row]);
        }
    }
    if (variationIds.length > 0) {
        for (const variation of await ProductVariation.query().whereIn("id", variationIds)) {
            variations.set(Number(variation.id), variation);
        }
    }

    const out: SalesInvoiceWarning[] = [];
    lines.forEach((line, position) => {
        if (line.kind !== "product") return;
        const product = line.productId === null ? undefined : products.get(line.productId);
        if (!product || product.deletedAt) {
            out.push({ code: "product_deleted", line: position });
            return;
        }
        const variation = line.variationId === null ? null : (variations.get(line.variationId) ?? null);
        if ((line.variationIdSnapshot !== null && line.variationId === null) || (variation !== null && variation.deletedAt)) {
            out.push({ code: "variation_deleted", line: position });
            return;
        }
        if (product.status !== "publish" || (variation !== null && variation.status !== "active")) {
            out.push({ code: "unpublished", line: position });
            return;
        }
        const { stockStatus, maxQuantity } = summarizeInventory(
            inventory.get(key(line.productId!, line.variationId)) ?? [],
            product.soldIndividually,
        );
        const quantity = line.quantityMilli / 1000;
        if (stockStatus === "out_of_stock") out.push({ code: "out_of_stock", line: position });
        else if (maxQuantity !== null && quantity > maxQuantity) out.push({ code: "insufficient_stock", line: position });
        const price = resolvePrice(product, variation).effectivePrice;
        const currentPrice = price === null || price === undefined ? null : Number(price);
        /** In whole Toman, as a document holds prices: a change below that is none the shop could type. */
        if (
            line.catalogPrice !== null &&
            currentPrice !== null &&
            wholeTomanPrice(currentPrice) !== wholeTomanPrice(line.catalogPrice)
        ) {
            out.push({ code: "price_changed", line: position, current_price: currentPrice });
        }
    });
    return out;
}

/** How many product rows are unavailable (a first send refuses them). */
export function unavailableCount(warnings: readonly SalesInvoiceWarning[]): number {
    return warnings.filter((warning) => UNAVAILABLE_LINE_WARNINGS.has(warning.code as SalesInvoiceLineWarning)).length;
}

/**
 * Whether the shop can take an online payment: an enabled gateway whose adapter is implemented and
 * redirects to a PSP (cash on delivery and bank transfer cannot pay a link).
 */
export async function hasOnlineGateway(): Promise<boolean> {
    const gateways = await PaymentGateway.query().where("tenant_id", String(currentTenantId())).where("enabled", true);
    return gateways.some(
        (gateway) =>
            paymentAdapterRegistry.has(gateway.code) &&
            paymentAdapterRegistry.implementationStatus(gateway.code) === "live" &&
            paymentAdapterRegistry.get(gateway.code).capabilities.redirect,
    );
}
