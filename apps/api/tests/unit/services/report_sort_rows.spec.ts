import { test } from "@japa/runner";

import { sortRows } from "#services/reports/analytics_service";

type Row = { inventory_id: number; name: string; stock: number | null };

const rows = (): Row[] => [
    { inventory_id: 4, name: "b", stock: 3 },
    { inventory_id: 2, name: "a", stock: null },
    { inventory_id: 3, name: "a", stock: 3 },
    { inventory_id: 1, name: "c", stock: 0 },
    { inventory_id: 5, name: "a", stock: null },
];

test.group("Reports | sortRows", () => {
    test("ties fall back to the row id, so every page size shows the same leading rows", ({ assert }) => {
        const asc = rows();
        sortRows(asc, "stock", "asc", "inventory_id");
        assert.deepEqual(
            asc.map((row) => row.inventory_id),
            [1, 3, 4, 2, 5],
        );

        const byName = rows();
        sortRows(byName, "name", "asc", "inventory_id");
        assert.deepEqual(
            byName.map((row) => row.inventory_id),
            [2, 3, 5, 4, 1],
        );
    });

    test("missing values sort last in both directions", ({ assert }) => {
        const desc = rows();
        sortRows(desc, "stock", "desc", "inventory_id");
        assert.deepEqual(
            desc.map((row) => row.inventory_id),
            [3, 4, 1, 2, 5],
        );
    });

    test("the order does not depend on the order rows came in", ({ assert }) => {
        const forward = rows();
        const backward = rows().reverse();
        sortRows(forward, "stock", "asc", "inventory_id");
        sortRows(backward, "stock", "asc", "inventory_id");
        assert.deepEqual(forward, backward);
    });
});
