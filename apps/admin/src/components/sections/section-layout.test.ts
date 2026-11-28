import { describe, expect, it } from "vitest";

import { idsFromSignature, idsSignature, loadSectionLayout, reconcileOrder } from "./section-layout";

const defaults = { order: ["a", "b", "c"], collapsed: { c: true } };

function storageWith(entries: Record<string, string>): Pick<Storage, "getItem"> {
    return { getItem: (key) => entries[key] ?? null };
}

describe("reconcileOrder", () => {
    it("keeps the saved order, drops removed ids and appends new ones", () => {
        expect(reconcileOrder(["a", "b", "c", "d"], ["c", "x", "a"])).toEqual(["c", "a", "b", "d"]);
    });

    it("uses the default order when nothing is saved", () => {
        expect(reconcileOrder(["a", "b"], null)).toEqual(["a", "b"]);
        expect(reconcileOrder(["a", "b"], [])).toEqual(["a", "b"]);
    });
});

describe("loadSectionLayout", () => {
    it("returns the defaults without storage", () => {
        expect(loadSectionLayout(null, "grid", defaults)).toBe(defaults);
    });

    it("restores the saved order and merges collapsed state over the defaults", () => {
        const storage = storageWith({ "grid.order": '["c","a","b"]', "grid.collapsed": '{"a":true,"c":false}' });
        expect(loadSectionLayout(storage, "grid", defaults)).toEqual({
            order: ["c", "a", "b"],
            collapsed: { a: true, c: false },
        });
    });

    it("falls back to the defaults on corrupt JSON", () => {
        expect(loadSectionLayout(storageWith({ "grid.order": "{nope" }), "grid", defaults)).toBe(defaults);
    });

    it("ignores a saved order that is not an array of ids", () => {
        const storage = storageWith({ "grid.order": '{"a":1}' });
        expect(loadSectionLayout(storage, "grid", defaults).order).toEqual(["a", "b", "c"]);
    });

    it("keys each grid separately", () => {
        const storage = storageWith({ "other.order": '["b","a","c"]' });
        expect(loadSectionLayout(storage, "grid", defaults).order).toEqual(["a", "b", "c"]);
    });
});

describe("idsSignature / idsFromSignature", () => {
    it.each([[[] as string[]], [["a"]], [["general", "pricing", "how-it-sells"]], [["a b", "c,d"]]])("round-trips %j", (ids) => {
        expect(idsFromSignature(idsSignature(ids))).toEqual(ids);
    });

    it("gives equal signatures for equal id lists built as different arrays", () => {
        expect(idsSignature(["a", "b"])).toBe(idsSignature(["a", "b"].slice()));
    });

    it("distinguishes order and comma-joined-looking ids", () => {
        expect(idsSignature(["a", "b"])).not.toBe(idsSignature(["b", "a"]));
        expect(idsSignature(["a,b"])).not.toBe(idsSignature(["a", "b"]));
    });
});
