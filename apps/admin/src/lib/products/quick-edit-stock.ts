import type { Backorders, StockStatus } from "#/lib/types";

/** The product-level stock edit quick edit sends to `PATCH /products/:id/inventory`. */
export interface QuickEditStockEdit {
    variation_id: null;
    manage_stock?: boolean;
    stock_quantity?: number;
    stock_status?: StockStatus;
    backorders?: Backorders;
    low_stock_threshold?: number | null;
}

/** The quick-edit form's stock fields (initial values or the submitted ones). */
export interface QuickEditStockFields {
    manageStock: boolean;
    stockQuantity: number | null;
    stockStatus: StockStatus;
    lowStockThreshold: number | null;
    backorders: Backorders;
}

/**
 * The stock part of a quick-edit save, or `null` when none of it changed. Only changed fields are
 * sent. While stock is tracked the quantity is sent (it goes through the inventory ledger, which
 * derives the status and wakes back-in-stock alerts) and the status never is; while it is not
 * tracked only the owner's status is sent. Tracking, backorders and the low-stock threshold are
 * row settings sent whenever they change.
 */
export function quickEditStockEdit(initial: QuickEditStockFields, values: QuickEditStockFields): QuickEditStockEdit | null {
    const edit: QuickEditStockEdit = { variation_id: null };
    if (values.manageStock !== initial.manageStock) edit.manage_stock = values.manageStock;
    if (values.manageStock) {
        const quantity = values.stockQuantity ?? 0;
        if (quantity !== (initial.stockQuantity ?? 0) || edit.manage_stock !== undefined) edit.stock_quantity = quantity;
        if (values.backorders !== initial.backorders) edit.backorders = values.backorders;
        if (values.lowStockThreshold !== initial.lowStockThreshold) edit.low_stock_threshold = values.lowStockThreshold;
    } else if (values.stockStatus !== initial.stockStatus || edit.manage_stock !== undefined) {
        edit.stock_status = values.stockStatus;
    }
    return Object.keys(edit).length > 1 ? edit : null;
}
