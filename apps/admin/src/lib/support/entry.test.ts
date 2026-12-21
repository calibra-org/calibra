import { describe, expect, it } from "vitest";

import { newTicketSearch, parseNewTicketSearch, refFromPath, type SupportEntry } from "./entry";

/** The `/support/new` query an entry point opens the page with (`docs/support.md` §2). */
describe("new-ticket search", () => {
    const read = (search: Record<string, string>) => parseNewTicketSearch(new URLSearchParams(search));

    it.each<[SupportEntry, Record<string, string>]>([
        [{}, {}],
        [{ topic: "payments" }, { topic: "payments" }],
        [{ ref: { kind: "order", id: 12 } }, { ref: "order-12" }],
        [
            { topic: "billing", ref: { kind: "payment", id: 3 }, requestId: "req-a1" },
            { topic: "billing", ref: "payment-3", request: "req-a1" },
        ],
    ])("%j round-trips as %j", (entry, search) => {
        expect(newTicketSearch(entry)).toEqual(search);
        expect(read(search)).toEqual({ entry, from: null });
    });

    it("cleans a request id to the characters it may carry", () => {
        expect(newTicketSearch({ requestId: "a b/c?d=é_1" }).request).toBe("abcd1");
    });

    it("drops parts it cannot validate", () => {
        expect(newTicketSearch({ topic: "Payments!", ref: { kind: "order", id: 0 } })).toEqual({});
        expect(read({ topic: "PAY", ref: "widget-3", request: "" })).toEqual({ entry: {}, from: null });
    });

    it("keeps only a shop-relative origin path, never this page or another host", () => {
        expect(newTicketSearch({}, "/orders/12?tab=notes")).toEqual({ from: "/orders/12" });
        expect(newTicketSearch({}, "/support/new")).toEqual({});
        expect(read({ from: "//evil.example" }).from).toBeNull();
        expect(read({ from: "https://evil.example" }).from).toBeNull();
        expect(read({ from: "/products/7" }).from).toBe("/products/7");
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
