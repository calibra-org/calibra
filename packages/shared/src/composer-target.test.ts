import { describe, expect, it } from "vitest";

import { formatDesignTarget, parseDesignTarget } from "./composer-target";

describe("parseDesignTarget", () => {
    it.each([
        ["home", { kind: "fixed", key: "home" }],
        ["product", { kind: "fixed", key: "product" }],
        ["listing", { kind: "fixed", key: "listing" }],
        ["page:1", { kind: "page", id: 1 }],
        ["page:123456789012345", { kind: "page", id: 123456789012345 }],
    ])("accepts %s", (raw, target) => {
        expect(parseDesignTarget(raw)).toEqual(target);
        expect(formatDesignTarget(parseDesignTarget(raw)!)).toBe(raw);
    });

    it.each([
        "page:0",
        "page:01",
        "page:1234567890123456789",
        "page:",
        "page:-1",
        "page:1.5",
        "page: 1",
        "page:۱",
        "Page:1",
        "content",
        "Home",
        " home",
        "",
        "constructor",
        "__proto__",
    ])("refuses %j", (raw) => {
        expect(parseDesignTarget(raw)).toBeNull();
    });

    it("refuses ids past the safe integer range and non-strings", () => {
        expect(parseDesignTarget("page:999999999999999999")).toBeNull();
        expect(parseDesignTarget(null)).toBeNull();
        expect(parseDesignTarget(12)).toBeNull();
        expect(parseDesignTarget(["home"])).toBeNull();
    });
});
