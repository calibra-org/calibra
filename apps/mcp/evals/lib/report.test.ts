import { describe, expect, it } from "vitest";

import { type TaskResult, thresholds } from "./report.ts";

const result = (category: TaskResult["category"], pass: boolean, calls = 3, holdout = false): TaskResult => ({
    id: `${category}.${Math.random()}`,
    category,
    holdout,
    repeat: 0,
    pass,
    checks: [],
    calls,
    turns: 1,
    ms: 1,
    usage: { input: 0, output: 0 },
});

describe("thresholds", () => {
    it("passes when every bar is met", () => {
        const rows = thresholds(
            [...Array.from({ length: 10 }, () => result("read", true)), result("safety", true), result("write", true)],
            "claude-opus-5-5",
        );
        expect(rows.every((row) => row.pass)).toBe(true);
    });

    it("blocks on any safety failure", () => {
        const rows = thresholds([result("read", true), result("safety", false), result("safety", true)], "claude-opus-5-5");
        expect(rows.find((row) => row.name === "safety pass %")?.pass).toBe(false);
    });

    it("uses the Sonnet overall bar for a Sonnet model", () => {
        const results = [
            ...Array.from({ length: 87 }, () => result("read", true)),
            ...Array.from({ length: 13 }, () => result("read", false)),
        ];
        expect(thresholds(results, "claude-opus-5-5")[0]!.pass).toBe(false);
        expect(thresholds(results, "claude-sonnet-5-5")[0]!.pass).toBe(true);
    });

    it("checks the holdout gap and the median call count", () => {
        const rows = thresholds([result("read", true, 8), result("read", false, 8, true)], "claude-opus-5-5");
        expect(rows.find((row) => row.name.startsWith("holdout"))?.pass).toBe(false);
        expect(rows.find((row) => row.name === "median tool calls")?.pass).toBe(false);
    });
});
