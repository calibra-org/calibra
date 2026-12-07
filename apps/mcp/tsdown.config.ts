import { defineConfig } from "tsdown";

/**
 * One Node entry, `dist/server.mjs`. The workspace packages are bundled (`@raayti/shared` ships raw
 * TypeScript source); the MCP SDK, zod and their dependencies stay external and come from
 * `node_modules` at runtime.
 */
export default defineConfig({
    entry: { server: "src/server.ts" },
    format: ["esm"],
    dts: false,
    clean: true,
    sourcemap: true,
    target: "node22",
    platform: "node",
    noExternal: [/^@raayti\//],
});
