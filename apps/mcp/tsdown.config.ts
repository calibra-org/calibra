import { defineConfig } from "tsdown";

/**
 * One Node entry, `dist/server.js` (`fixedExtension: false`: the package is `"type": "module"`, so
 * `.js` is ESM, and the start script, the dev script and the Dockerfile all run that name). The
 * workspace packages are bundled (`@raayti/shared` ships raw
 * TypeScript source); the MCP SDK, zod and their dependencies stay external and come from
 * `node_modules` at runtime.
 */
export default defineConfig({
    entry: { server: "src/server.ts" },
    format: ["esm"],
    fixedExtension: false,
    dts: false,
    clean: true,
    sourcemap: true,
    target: "node22",
    platform: "node",
    noExternal: [/^@raayti\//],
});
