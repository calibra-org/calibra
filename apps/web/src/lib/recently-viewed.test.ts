import assert from "node:assert/strict";
import { test } from "node:test";

import { parseRecent, pushRecent, recentIds, toMergeItems } from "#/lib/recently-viewed";

const t0 = new Date("2026-11-01T10:00:00Z");
const t1 = new Date("2026-11-01T11:00:00Z");

test("parseRecent drops malformed entries and duplicates", () => {
    const raw = JSON.stringify([
        { id: 3, at: t1.toISOString() },
        { id: "x", at: t0.toISOString() },
        { id: 3, at: t0.toISOString() },
        { id: 4, at: "not a date" },
        { id: 5, at: t0.toISOString() },
    ]);
    assert.deepEqual(parseRecent(raw), [
        { id: 3, at: t1.toISOString() },
        { id: 5, at: t0.toISOString() },
    ]);
    assert.deepEqual(parseRecent("{oops"), []);
    assert.deepEqual(parseRecent(JSON.stringify({ id: 1 })), []);
    assert.deepEqual(parseRecent(null), []);
});

test("pushRecent moves a re-viewed product to the front and caps the list", () => {
    let list = pushRecent([], 1, t0);
    list = pushRecent(list, 2, t0);
    list = pushRecent(list, 1, t1);
    assert.deepEqual(
        list.map((e) => e.id),
        [1, 2],
    );
    assert.equal(list[0]!.at, t1.toISOString());
    const capped = [1, 2, 3, 4].reduce((acc, id) => pushRecent(acc, id, t0, 3), [] as ReturnType<typeof pushRecent>);
    assert.deepEqual(
        capped.map((e) => e.id),
        [4, 3, 2],
    );
});

test("recentIds excludes the current product and limits the rail", () => {
    const list = [5, 4, 3, 2, 1].map((id) => ({ id, at: t0.toISOString() }));
    assert.deepEqual(recentIds(list, 4, 3), [5, 3, 2]);
    assert.deepEqual(recentIds(list, null), [5, 4, 3, 2, 1]);
});

test("toMergeItems shapes the API batch and never exceeds 50", () => {
    const list = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, at: t0.toISOString() }));
    const items = toMergeItems(list);
    assert.equal(items.length, 50);
    assert.deepEqual(items[0], { product_id: 1, viewed_at: t0.toISOString() });
});
