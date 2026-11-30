import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createBatchLoader } from "#/lib/batch-loader";

/** A manual scheduler: windows close only when the test says so. */
function manual() {
    const queue: (() => void)[] = [];
    return {
        schedule: (flush: () => void) => void queue.push(flush),
        close: () => {
            for (const flush of queue.splice(0)) flush();
        },
    };
}

describe("createBatchLoader", () => {
    it("sends every key of one window in one dispatch and answers each caller in order", async () => {
        const calls: string[][] = [];
        const clock = manual();
        const loader = createBatchLoader<string, string>(
            async (keys) => {
                calls.push(keys);
                return keys.map((key) => key.toUpperCase());
            },
            { maxBatchSize: 16, schedule: clock.schedule },
        );
        const answers = Promise.all([loader.load("a"), loader.load("b"), loader.load("c")]);
        clock.close();
        assert.deepEqual(await answers, ["A", "B", "C"]);
        assert.deepEqual(calls, [["a", "b", "c"]]);
    });

    it("asks once for a repeated key, within and across windows", async () => {
        const calls: string[][] = [];
        const clock = manual();
        const loader = createBatchLoader<string, number>(
            async (keys) => {
                calls.push(keys);
                return keys.map((key) => key.length);
            },
            { maxBatchSize: 16, schedule: clock.schedule },
        );
        const first = Promise.all([loader.load("x"), loader.load("x")]);
        clock.close();
        assert.deepEqual(await first, [1, 1]);
        const again = loader.load("x");
        clock.close();
        assert.equal(await again, 1);
        assert.deepEqual(calls, [["x"]]);
    });

    it("splits a window larger than the batch size", async () => {
        const calls: string[][] = [];
        const clock = manual();
        const loader = createBatchLoader<string, string>(
            async (keys) => {
                calls.push(keys);
                return keys;
            },
            { maxBatchSize: 2, schedule: clock.schedule },
        );
        const answers = Promise.all(["1", "2", "3", "4", "5"].map((key) => loader.load(key)));
        clock.close();
        assert.deepEqual(await answers, ["1", "2", "3", "4", "5"]);
        assert.deepEqual(calls, [["1", "2"], ["3", "4"], ["5"]]);
    });

    it("keeps solo keys out of the shared dispatch", async () => {
        const calls: string[][] = [];
        const clock = manual();
        const loader = createBatchLoader<string, string>(
            async (keys) => {
                calls.push(keys);
                return keys;
            },
            { maxBatchSize: 16, schedule: clock.schedule, solo: (key) => key.startsWith("search") },
        );
        const answers = Promise.all([loader.load("a"), loader.load("search:x"), loader.load("b")]);
        clock.close();
        await answers;
        assert.deepEqual(calls, [["search:x"], ["a", "b"]]);
    });

    it("rejects only the callers of a failed dispatch", async () => {
        const clock = manual();
        const loader = createBatchLoader<string, string>(
            async (keys) => {
                if (keys.includes("bad")) throw new Error("down");
                return keys;
            },
            { maxBatchSize: 1, schedule: clock.schedule },
        );
        const good = loader.load("good");
        const bad = loader.load("bad");
        clock.close();
        assert.equal(await good, "good");
        await assert.rejects(bad, /down/);
    });

    it("rejects every caller when the answer does not match the keys", async () => {
        const clock = manual();
        const loader = createBatchLoader<string, string>(async () => ["only one"], {
            maxBatchSize: 16,
            schedule: clock.schedule,
        });
        const both = Promise.allSettled([loader.load("a"), loader.load("b")]);
        clock.close();
        const settled = await both;
        assert.ok(settled.every((result) => result.status === "rejected"));
    });

    it("closes a window with the default scheduler (the next macrotask)", async () => {
        const calls: string[][] = [];
        const loader = createBatchLoader<string, string>(
            async (keys) => {
                calls.push(keys);
                return keys;
            },
            { maxBatchSize: 16 },
        );
        const first = loader.load("a");
        await Promise.resolve();
        const second = loader.load("b");
        assert.deepEqual(await Promise.all([first, second]), ["a", "b"]);
        assert.deepEqual(calls, [["a", "b"]]);
    });
});
