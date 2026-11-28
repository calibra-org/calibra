import { describe, expect, it } from "vitest";

import type { ReportWindow } from "#/lib/queries/analytics";

import { reportResetKey, resolvePage } from "./use-report-page";

const base: ReportWindow = { from: "2026-11-22", to: "2026-11-28T23:59:59.999Z" };

describe("resolvePage", () => {
    it("keeps the chosen page while the key is unchanged", () => {
        expect(resolvePage({ key: "a", page: 4 }, "a")).toBe(4);
    });

    it("falls back to page 1 once the key changes", () => {
        expect(resolvePage({ key: "a", page: 4 }, "b")).toBe(1);
    });
});

describe("reportResetKey", () => {
    it("is stable for an identical window and filters", () => {
        expect(reportResetKey({ ...base }, "shoes")).toBe(reportResetKey({ ...base }, "shoes"));
    });

    it.each([
        ["from", { ...base, from: "2026-11-01" }],
        ["to", { ...base, to: "2026-11-25T23:59:59.999Z" }],
        ["interval", { ...base, interval: "week" as const }],
    ])("changes when the %s changes", (_label, changed) => {
        expect(reportResetKey(changed)).not.toBe(reportResetKey(base));
    });

    it("ignores the comparison bounds, which the table request never sends", () => {
        const compared: ReportWindow = { ...base, compareFrom: "2026-11-15", compareTo: "2026-11-21" };
        expect(reportResetKey(compared)).toBe(reportResetKey(base));
    });

    it("changes when a report filter changes", () => {
        expect(reportResetKey(base, "shoes")).not.toBe(reportResetKey(base, "hats"));
    });
});
