/** @vitest-environment node */
import { createSerializer } from "nuqs";
import { describe, expect, it } from "vitest";

import { parseSort, tenantsUrlState } from "./tenants-url-state";

describe("tenants URL state", () => {
    it.each([
        ["name:asc", { field: "name", dir: "asc" }],
        ["status:desc", { field: "status", dir: "desc" }],
        ["health_score:asc", { field: "health_score", dir: "asc" }],
        ["billing_balance_due:desc", { field: "billing_balance_due", dir: "desc" }],
        ["created_at:desc", null],
        ["name:sideways", null],
        ["", null],
        [null, null],
    ])("parseSort(%j)", (raw, expected) => {
        expect(parseSort(raw)).toEqual(expected);
    });

    it("omits defaults and round-trips filters through the query string", () => {
        const serialize = createSerializer(tenantsUrlState);
        expect(serialize({ q: "", tab: "live", plan: null, sort: null, page: 1 })).toBe("");
        const qs = serialize({ q: "aurora", tab: "archived", plan: 3, sort: "name:asc", page: 2 });
        const params = new URLSearchParams(qs);
        expect(params.get("q")).toBe("aurora");
        expect(params.get("tab")).toBe("archived");
        expect(params.get("plan")).toBe("3");
        expect(params.get("sort")).toBe("name:asc");
        expect(params.get("page")).toBe("2");
        expect(tenantsUrlState.page.parse(params.get("page") ?? "")).toBe(2);
        expect(tenantsUrlState.tab.parse("bogus")).toBeNull();
        expect(tenantsUrlState.health.parse("critical")).toBe("critical");
        expect(tenantsUrlState.health.parse("meh")).toBeNull();
    });
});
