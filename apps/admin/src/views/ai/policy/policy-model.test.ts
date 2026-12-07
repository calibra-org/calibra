import { describe, expect, it } from "vitest";

import type { AiBudgetLimits } from "#/lib/queries/ai";

import {
    type BudgetTable,
    budgetProblems,
    budgetsPatch,
    budgetUnit,
    copyTable,
    isDefaultTable,
    parseHosts,
} from "./policy-model";

const LIMITS: AiBudgetLimits = {
    price_drift_max_pct: 30,
    products_touched_per_day: 100,
    bulk_items_max: 500,
    bulk_items_per_day: 2000,
    coupon_max_percent: 50,
    coupon_max_fixed_rial: 20_000_000,
    trash_per_day: 50,
    customer_rows_per_day: 500,
    customer_export_max_rows: 5000,
    writes_per_day: 2000,
};

function table(): BudgetTable {
    return { owner: { ...LIMITS }, admin: { ...LIMITS }, staff: { ...LIMITS, price_drift_max_pct: 15 } };
}

describe("parseHosts", () => {
    it("splits lines and commas, lowercases, strips a scheme or path and dedupes", () => {
        expect(parseHosts("CDN.Example.com\nhttps://img.example.org/a.png, cdn.example.com\n\n")).toEqual({
            hosts: ["cdn.example.com", "img.example.org"],
            problem: null,
        });
    });

    it("refuses IP addresses, wildcards and single labels", () => {
        expect(parseHosts("10.0.0.1").problem).toEqual({ host: "10.0.0.1", reason: "ip" });
        expect(parseHosts("[::1]").problem?.reason).toBe("ip");
        expect(parseHosts("*.example.com").problem).toEqual({ host: "*.example.com", reason: "invalid" });
        expect(parseHosts("localhost").problem?.reason).toBe("invalid");
    });

    it("allows at most twenty", () => {
        const text = Array.from({ length: 21 }, (_, i) => `h${i}.example.com`).join("\n");
        expect(parseHosts(text).problem).toEqual({ host: "h20.example.com", reason: "tooMany" });
    });
});

describe("budget table", () => {
    it("names each unit", () => {
        expect(budgetUnit("price_drift_max_pct")).toBe("percent");
        expect(budgetUnit("coupon_max_percent")).toBe("percent");
        expect(budgetUnit("coupon_max_fixed_rial")).toBe("rial");
        expect(budgetUnit("writes_per_day")).toBe("count");
    });

    it("refuses a cell over its ceiling or above the next role", () => {
        const draft = table();
        draft.owner.coupon_max_percent = 120;
        draft.staff.bulk_items_max = 600;
        draft.admin.trash_per_day = 60;
        const problems = budgetProblems(draft);
        expect(problems.get("owner.coupon_max_percent")).toEqual({ kind: "ceiling", max: 100 });
        expect(problems.get("staff.bulk_items_max")).toEqual({ kind: "aboveRole", role: "admin" });
        expect(problems.get("admin.trash_per_day")).toEqual({ kind: "aboveRole", role: "owner" });
        expect(problems.size).toBe(3);
        expect(budgetProblems(table()).size).toBe(0);
    });

    it("patches only the changed cells", () => {
        const current = table();
        const draft = copyTable(current);
        expect(budgetsPatch(current, draft)).toBeUndefined();
        draft.staff.writes_per_day = 300;
        draft.owner.coupon_max_fixed_rial = 30_000_000;
        expect(budgetsPatch(current, draft)).toEqual({
            owner: { coupon_max_fixed_rial: 30_000_000 },
            staff: { writes_per_day: 300 },
        });
        expect(current.staff.writes_per_day).toBe(2000);
    });

    it("knows a table at the defaults", () => {
        expect(isDefaultTable(table(), table())).toBe(true);
        const changed = table();
        changed.admin.writes_per_day = 1;
        expect(isDefaultTable(changed, table())).toBe(false);
    });
});
