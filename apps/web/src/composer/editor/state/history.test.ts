import type { DesignDocument } from "@calibra/composer";
import assert from "node:assert/strict";
import { test } from "node:test";

import { emptyHistory, HISTORY_LIMIT, record, redo, undo } from "./history";

const doc = (n: number) => ({ schema: 1, template: `t${n}` }) as unknown as DesignDocument;
const entry = (n: number) => ({ doc: doc(n), label: `step ${n}`, selection: null });

test("undo and redo walk the snapshots", () => {
    let history = record(emptyHistory(), entry(0), 0);
    history = record(history, entry(1), 10);
    const back = undo(history, entry(2))!;
    assert.equal(back.entry.doc.template, "t1");
    const forward = redo(back.history, back.entry)!;
    assert.equal(forward.entry.doc.template, "t2");
    assert.equal(undo(emptyHistory(), entry(0)), null);
});

test("typing in the same field within a second is one step", () => {
    let history = record(emptyHistory(), entry(0), 0, "a:title");
    history = record(history, entry(1), 500, "a:title");
    history = record(history, entry(2), 900, "a:title");
    assert.equal(history.past.length, 1);
    history = record(history, entry(3), 3000, "a:title");
    assert.equal(history.past.length, 2);
});

test("caps the history and clears redo on a new step", () => {
    let history = emptyHistory();
    for (let i = 0; i < HISTORY_LIMIT + 10; i += 1) history = record(history, entry(i), i * 2000);
    assert.equal(history.past.length, HISTORY_LIMIT);
    const back = undo(history, entry(999))!;
    assert.equal(record(back.history, entry(1000), 0).future.length, 0);
});
