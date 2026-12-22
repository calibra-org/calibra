import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        environment: "node",
        include: ["src/**/*.test.ts"],
        /** The property suite walks 5,000 random documents; shared CI runners need more than the 5 s default. */
        testTimeout: 60_000,
    },
});
