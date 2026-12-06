import { describe, expect, it } from "vitest";

import { filterByCapability, isAllowed, refusalOf } from "./capabilities";

/** The role gates read from `GET /admin/membership` (`docs/multi-workspace.md` §5.2.7). Fail closed. */
const map = {
    "orders.manage": { allowed: true },
    "design.manage": { allowed: false, required: "admin" as const },
    "team.manage": { allowed: false },
};

describe("isAllowed", () => {
    it("grants only an explicit allowed entry", () => {
        expect(isAllowed(map, "orders.manage")).toBe(true);
        expect(isAllowed(map, "design.manage")).toBe(false);
        expect(isAllowed(map, "billing.view")).toBe(false);
        expect(isAllowed(null, "orders.manage")).toBe(false);
        expect(isAllowed(undefined, "orders.manage")).toBe(false);
    });
});

describe("refusalOf", () => {
    it("names the role a refusal needs, the strictest when the API does not say", () => {
        expect(refusalOf(map, "orders.manage")).toBeNull();
        expect(refusalOf(map, "design.manage")).toBe("admin");
        expect(refusalOf(map, "team.manage")).toBe("owner");
        expect(refusalOf(map, "billing.view")).toBe("owner");
    });
});

describe("filterByCapability", () => {
    it("keeps ungated items and the ones the caller holds", () => {
        const items = [
            { id: "a" },
            { id: "b", capability: "orders.manage" as const },
            { id: "c", capability: "design.manage" as const },
        ];
        expect(filterByCapability(items, map).map((item) => item.id)).toEqual(["a", "b"]);
        expect(filterByCapability(items, null).map((item) => item.id)).toEqual(["a"]);
    });
});
