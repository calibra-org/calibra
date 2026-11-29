import { defineConfig } from "vitest/config";

export default defineConfig({
    /** The app's tsconfig keeps `jsx: preserve` for Next; tests compile JSX with the automatic runtime. */
    oxc: { jsx: { runtime: "automatic" } },
    test: {
        environment: "jsdom",
        include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
        globals: true,
    },
    resolve: {
        alias: {
            "#": new URL("./src", import.meta.url).pathname,
        },
    },
});
