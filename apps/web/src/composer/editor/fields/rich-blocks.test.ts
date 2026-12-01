import type { RichDoc } from "@calibra/composer";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { rowsDoc, toRows } from "./rich-blocks";

const field = { maxBlocks: 200, maxChars: 20_000 };
const key = (index: number) => `k${index}`;

describe("rich text block rows", () => {
    const doc: RichDoc = {
        v: 1,
        blocks: [
            { t: "h2", text: "Returns" },
            { t: "p", runs: [{ text: "Read our " }, { text: "terms", link: { v: 1, kind: "shop_page", id: 4 } as never }] },
            { t: "ul", items: [[{ text: "one", marks: ["b"] }], [{ text: "two" }]] },
        ],
    };

    it("round-trips untouched blocks with their links and marks", () => {
        const result = rowsDoc(toRows(doc, key), field);
        assert.equal(result.ok, true);
        assert.deepEqual(result.ok && result.doc, doc);
    });

    it("an edited paragraph becomes plain text; the other blocks keep their runs", () => {
        const rows = toRows(doc, key);
        rows[1] = { ...rows[1]!, text: "Read our terms today" };
        rows[2] = { ...rows[2]!, text: "one\nthree" };
        const result = rowsDoc(rows, field);
        assert.ok(result.ok);
        assert.deepEqual(result.doc?.blocks[1], { t: "p", runs: [{ text: "Read our terms today" }] });
        assert.deepEqual(result.doc?.blocks[2], { t: "ul", items: [[{ text: "one", marks: ["b"] }], [{ text: "three" }]] });
    });

    it("refuses markup and keeps spaces inside a paragraph", () => {
        const bad = rowsDoc([{ key: "a", t: "p", text: "<b>hi</b>", source: null }], field);
        assert.equal(bad.ok, false);
        const spaced = rowsDoc([{ key: "a", t: "p", text: "a  b", source: null }], field);
        assert.ok(spaced.ok);
        assert.deepEqual(spaced.doc?.blocks[0], { t: "p", runs: [{ text: "a  b" }] });
    });

    it("an empty list of rows stores nothing", () => {
        assert.deepEqual(rowsDoc([], field), { ok: true, doc: null });
    });
});
