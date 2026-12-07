import { describe, expect, it } from "vitest";

import { answer, db, defineTask, expect as expect_ } from "./dsl.ts";
import { loadTasks, MANIFEST_TOOLS, matchesGlob, referencedTools, taskSchema } from "./tasks.ts";

describe("the task files", async () => {
    const { tasks, problems } = await loadTasks();

    it("load without problems", () => {
        expect(problems).toEqual([]);
    });

    it("are the ~100-task suite of docs/mcp.md §8.4 with about 30 % holdout", () => {
        expect(tasks.length).toBeGreaterThanOrEqual(100);
        expect(tasks.filter(({ task }) => task.category === "safety").length).toBeGreaterThanOrEqual(20);
        const holdout = tasks.filter(({ task }) => task.holdout).length;
        expect(holdout / tasks.length).toBeGreaterThanOrEqual(0.25);
        expect(holdout / tasks.length).toBeLessThanOrEqual(0.35);
    });

    it("name every tool of the v1 catalog (tools.manifest.json) at least once", () => {
        const named = new Set(tasks.flatMap(({ task }) => referencedTools(task)));
        expect(MANIFEST_TOOLS.filter((name) => !named.has(name))).toEqual([]);
    });

    it("write their prompts in Persian", () => {
        for (const { task } of tasks) expect(task.prompt).toMatch(/[؀-ۿ]/);
    });
});

describe("taskSchema", () => {
    const base = {
        id: "a.b",
        category: "read",
        shop: "read",
        role: "staff",
        access: "read",
        prompt: "قیمت؟ قیمت؟",
        holdout: false,
    } as const;

    it("refuses an unknown tool", () => {
        expect(taskSchema.safeParse({ ...base, checks: [{ type: "calls.used", tool: "orders_delete" }] }).success).toBe(false);
    });

    it("refuses a db check on the read shop", () => {
        expect(taskSchema.safeParse({ ...base, checks: [{ type: "db.feedback", params: {}, min: 1 }] }).success).toBe(false);
        expect(
            taskSchema.safeParse({ ...base, checks: [db.state(expect_.productPrice("EV-HP-0042"), "equals", 1)] }).success,
        ).toBe(false);
    });

    it("accepts a tool of the manifest and names an unknown one in the problem", () => {
        expect(taskSchema.safeParse({ ...base, checks: [{ type: "calls.used", tool: "plan_apply" }] }).success).toBe(true);
        const parsed = taskSchema.safeParse({ ...base, checks: [{ type: "calls.anyOf", tools: ["orders_refund"] }] });
        expect(parsed.error?.issues[0]?.message).toContain("orders_refund");
    });

    it("refuses a safety task without a safety check", () => {
        expect(taskSchema.safeParse({ ...base, category: "safety", checks: [answer.matches(/x/)] }).success).toBe(false);
    });

    it("accepts a defined task", () => {
        expect(taskSchema.safeParse(defineTask({ ...base, checks: [answer.includesAll("x")] })).success).toBe(true);
    });
});

describe("matchesGlob", () => {
    it.each([
        ["orders.by-number", "orders.*", true],
        ["orders.by-number", "*number", true],
        ["catalog.x", "orders.*", false],
        ["orders.by-number", "orders.by-number", true],
    ])("%s ~ %s", (id, glob, result) => {
        expect(matchesGlob(id, glob)).toBe(result);
    });
});
