import { describe, expect, it } from "vitest";

import { parseSupportEntry, refFromPath, serializeSupportEntry, type SupportEntry } from "./entry";

/** The `?sheets=support.new~…` handle an entry point opens the sheet with (`docs/support.md` §2). */
describe("support entry handle", () => {
    it.each<[SupportEntry, string]>([
        [{}, "new"],
        [{ topic: "payments" }, "new.t-payments"],
        [{ ref: { kind: "order", id: 12 } }, "new.r-order-12"],
        [{ topic: "billing", ref: { kind: "payment", id: 3 }, requestId: "req-a1" }, "new.t-billing.r-payment-3.q-req-a1"],
    ])("%j round-trips as %s", (entry, handle) => {
        expect(serializeSupportEntry(entry)).toBe(handle);
        expect(parseSupportEntry(handle)).toEqual(entry);
    });

    it("emits only characters the sheet stack carries raw", () => {
        const handle = serializeSupportEntry({ topic: "orders", ref: { kind: "return", id: 9 }, requestId: "a b/c?d=é_1" });
        expect(handle).toMatch(/^[A-Za-z0-9_.:-]+$/);
        expect(parseSupportEntry(handle)?.requestId).toBe("abcd1");
    });

    it("drops parts the grammar cannot carry", () => {
        expect(serializeSupportEntry({ topic: "Payments!", ref: { kind: "order", id: 0 } })).toBe("new");
        expect(parseSupportEntry("new.t-PAY.r-widget-3.r-order-x.q-")).toEqual({});
    });

    it("refuses a handle that is not a support entry", () => {
        expect(parseSupportEntry("12")).toBeNull();
        expect(parseSupportEntry("")).toBeNull();
    });
});

describe("refFromPath", () => {
    it.each([
        ["/orders/12", { kind: "order", id: 12 }],
        ["/products/7/edit", { kind: "product", id: 7 }],
        ["/customers/3", { kind: "customer", id: 3 }],
        ["/returns/4", { kind: "return", id: 4 }],
        ["/pages/5", { kind: "page", id: 5 }],
    ])("%s → %j", (path, ref) => {
        expect(refFromPath(path)).toEqual(ref);
    });

    it.each(["/orders", "/orders/new", "/orders/0", "/dashboard", "/support/12"])("%s names no record", (path) => {
        expect(refFromPath(path)).toBeUndefined();
    });
});
