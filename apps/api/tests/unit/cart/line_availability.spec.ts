import { test } from "@japa/runner";

import { type InventoryRowLike, summarizeInventory } from "#services/cart_line_availability";

function row(overrides: Partial<InventoryRowLike> = {}): InventoryRowLike {
    return {
        product_id: 1,
        variation_id: null,
        stock_quantity: 10,
        manage_stock: true,
        backorders: "no",
        stock_status: "instock",
        ...overrides,
    };
}

test.group("summarizeInventory", () => {
    test("{label}")
        .with([
            { label: "no inventory row is unmanaged and uncapped", rows: [], individual: false, status: "in_stock", max: null },
            { label: "no inventory row, sold individually caps at 1", rows: [], individual: true, status: "in_stock", max: 1 },
            {
                label: "tracked stock caps at the quantity",
                rows: [row({ stock_quantity: 3 })],
                individual: false,
                status: "in_stock",
                max: 3,
            },
            {
                label: "a large tracked stock is never exposed: the cap stops at the public line cap",
                rows: [row({ stock_quantity: 48 })],
                individual: false,
                status: "in_stock",
                max: 20,
            },
            {
                label: "rows across locations are summed",
                rows: [row({ stock_quantity: 3 }), row({ stock_quantity: 4 })],
                individual: false,
                status: "in_stock",
                max: 7,
            },
            {
                label: "sold individually wins over a larger stock",
                rows: [row({ stock_quantity: 9 })],
                individual: true,
                status: "in_stock",
                max: 1,
            },
            {
                label: "backorders allowed leaves it uncapped",
                rows: [row({ stock_quantity: 2, backorders: "yes" })],
                individual: false,
                status: "in_stock",
                max: null,
            },
            {
                label: "unmanaged row leaves it uncapped",
                rows: [row({ stock_quantity: 0, manage_stock: false })],
                individual: false,
                status: "in_stock",
                max: null,
            },
            {
                label: "in-stock flag with a zero quantity is not read as zero",
                rows: [row({ stock_quantity: 0 })],
                individual: false,
                status: "in_stock",
                max: null,
            },
            {
                label: "out of stock everywhere caps at 0",
                rows: [row({ stock_status: "outofstock", stock_quantity: 5 })],
                individual: false,
                status: "out_of_stock",
                max: 0,
            },
            {
                label: "backorder status when no row is in stock",
                rows: [row({ stock_status: "onbackorder", backorders: "notify", stock_quantity: 0 })],
                individual: false,
                status: "on_backorder",
                max: null,
            },
            {
                label: "any in-stock row wins over out-of-stock rows",
                rows: [row({ stock_status: "outofstock", stock_quantity: 0 }), row({ stock_quantity: 2 })],
                individual: false,
                status: "in_stock",
                max: 2,
            },
        ])
        .run(({ assert }, { rows, individual, status, max }) => {
            assert.deepEqual(summarizeInventory(rows, individual), { stockStatus: status, maxQuantity: max });
        });
});
