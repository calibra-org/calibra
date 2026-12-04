import { defineConfig } from "vitest/config";

export default defineConfig({
    /** tsconfig keeps JSX as-is for Next.js (`jsx: preserve`); tests importing `.tsx` modules need it compiled. */
    oxc: { jsx: { runtime: "automatic" } },
    test: {
        environment: "jsdom",
        include: ["src/**/*.test.ts", "src/**/*.test.tsx", "messages/**/*.test.ts"],
        globals: true,
    },
    resolve: {
        alias: {
            "#": new URL("./src", import.meta.url).pathname,
        },
    },
});
