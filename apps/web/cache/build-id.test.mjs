import assert from "node:assert/strict";
import { test } from "node:test";

/** The shared shell cache is keyed by the build id: two releases with one id serve each other's pages. */
test("every release has its own build id", async () => {
    const { default: config } = await import("../next.config.ts");
    const resolved = typeof config === "function" ? await config("phase-production-build", { defaultConfig: {} }) : config;
    const before = process.env.RAAYTI_TAG;
    try {
        process.env.RAAYTI_TAG = "abc-staging";
        assert.equal(await resolved.generateBuildId?.(), "abc-staging");
        delete process.env.RAAYTI_TAG;
        assert.equal(await resolved.generateBuildId?.(), null);
    } finally {
        if (before === undefined) delete process.env.RAAYTI_TAG;
        else process.env.RAAYTI_TAG = before;
    }
});
