/** The slice of a "next purchase" row its state is read from (the API's live fields). */
export interface SavedRowLike {
    price: number | null;
    current_price: number | null;
    quantity: number;
    stock_status: string;
    max_quantity: number | null;
    purchasable: boolean;
}

export type SavedRowState =
    | { kind: "unavailable" }
    | { kind: "outOfStock" }
    | { kind: "fewerLeft"; available: number }
    | { kind: "ready" };

/**
 * Whether a saved row can go back to the cart as it is, and what to tell the shopper first. Sold out
 * and gone rows can't move; a row with more units saved than are left can move that many. The API
 * re-checks everything on the move — this only decides what the row shows.
 */
export function savedRowState(row: SavedRowLike): SavedRowState {
    if (row.stock_status === "out_of_stock") return { kind: "outOfStock" };
    if (!row.purchasable) return { kind: "unavailable" };
    if (row.max_quantity !== null && row.max_quantity < row.quantity) {
        return row.max_quantity > 0 ? { kind: "fewerLeft", available: row.max_quantity } : { kind: "outOfStock" };
    }
    return { kind: "ready" };
}

/** The price change since the row was saved (the move always uses today's price), or `null`. */
export function savedPriceChange(row: Pick<SavedRowLike, "price" | "current_price">): { from: number; to: number } | null {
    if (row.price === null || row.current_price === null || row.price === row.current_price) return null;
    return { from: row.price, to: row.current_price };
}
