import { defineConfig } from "tsdown";

export default defineConfig({
    entry: {
        index: "src/index.ts",
        bazaar: "src/bazaar.ts",
        registry: "src/registry.ts",
        post: "src/post.ts",
        locales: "src/locales.ts",
    },
    format: ["esm"],
    dts: true,
    clean: true,
    sourcemap: true,
    target: "es2022",
    platform: "neutral",
});
