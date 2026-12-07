import { describe, expect, it } from "vitest";

import { answer, defineTask } from "./dsl.ts";
import { loadTasks, matchesGlob, taskSchema } from "./tasks.ts";

describe("the task files", async () => {
    const { tasks, problems } = await loadTasks();

    it("load without problems", () => {
        expect(problems).toEqual([]);
    });

    it("are the 50 wave-1 tasks with about 30 % holdout", () => {
        expect(tasks).toHaveLength(50);
        const holdout = tasks.filter(({ task }) => task.holdout).length;
        expect(holdout / tasks.length).toBeGreaterThanOrEqual(0.25);
        expect(holdout / tasks.length).toBeLessThanOrEqual(0.35);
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
