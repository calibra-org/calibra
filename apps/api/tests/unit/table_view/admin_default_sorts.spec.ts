import { test } from "@japa/runner";
import { readFile } from "node:fs/promises";

import type { TableView } from "#lib/table_view/types";
import { STOCK_TABLE_DEFAULT_SORT } from "#services/reports/analytics_service";

/**
 * The admin draws each grid's default sort from `apps/admin/src/lib/table-view/default-sorts.json`
 * before the first row arrives, while the API orders a request without `sort[]` by the view's
 * `defaultSort`. This spec keeps the two equal: change one, change the other.
 *
 * A view may lead with boolean grouping keys (pinned segments first, the fallback zone last); the
 * admin's entry is the first real sort after them, the column whose header shows the arrow.
 */
const DEFAULT_SORTS_FILE = new URL("../../../../admin/src/lib/table-view/default-sorts.json", import.meta.url);

type Entry = { field: string; dir: "asc" | "desc" };

async function adminDefaults(): Promise<Record<string, Entry>> {
    return JSON.parse(await readFile(DEFAULT_SORTS_FILE, "utf8")) as Record<string, Entry>;
}

async function loadView(key: string): Promise<TableView<never, never>> {
    const mod = (await import(`#table_views/${key}`)) as Record<string, unknown>;
    const views = Object.values(mod).filter(
        (value): value is TableView<never, never> => typeof value === "object" && value !== null && "config" in value,
    );
    if (views.length !== 1) throw new Error(`expected one table view exported from ${key}, found ${views.length}`);
    return views[0]!;
}

test.group("TableView | admin default sorts", () => {
    test("every admin list's default sort is the API view's", async ({ assert }) => {
        const defaults = await adminDefaults();
        const keys = Object.keys(defaults).filter((key) => key.startsWith("admin/"));
        assert.isAbove(keys.length, 0);
        for (const key of keys) {
            const view = await loadView(key);
            const columns = view.config.columns as Record<string, { type: string }>;
            const entries = view.config.defaultSort ?? [];
            const leading = entries.findIndex(([field]) => columns[field]?.type !== "boolean");
            assert.isAtLeast(leading, 0, `${key} has no defaultSort`);
            const [field, dir] = entries[leading]!;
            assert.deepEqual({ field, dir }, defaults[key], `${key}: the admin's default-sorts.json drifted from the view`);
            assert.include(view.allowedFields.orderable, field, `${key}: the default sort column must be orderable`);
        }
    });

    test("the stock report's default is the admin's", async ({ assert }) => {
        const defaults = await adminDefaults();
        assert.deepEqual(defaults["reports/stock"], {
            field: STOCK_TABLE_DEFAULT_SORT.orderBy,
            dir: STOCK_TABLE_DEFAULT_SORT.orderDir,
        });
    });
});
