/**
 * Zero-dependency test bootstrap for `node --test`. Node runs `.ts` natively (type stripping), but
 * it resolves specifiers the way the runtime does: no `#/` path alias and no extensionless relative
 * imports. This registers a resolve hook that maps `#/x` to `src/x` and retries extensionless
 * relative imports with `.ts` / `.tsx` / `/index.ts` — exactly what the bundler does for the app —
 * so pure helpers (money, locale, cart, variation, sanitizer) are unit-testable without vitest.
 */
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const SRC = new URL("../src/", import.meta.url).href;
const CANDIDATES = ["", ".ts", ".tsx", "/index.ts"];

function tryFile(base) {
    for (const suffix of CANDIDATES) {
        const url = base + suffix;
        const path = fileURLToPath(url);
        if (existsSync(path) && (suffix !== "" || /\.[cm]?[jt]sx?$/.test(path))) return url;
    }
    return null;
}

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier.startsWith("#/")) {
            const hit = tryFile(new URL(specifier.slice(2), SRC).href);
            if (hit) return { url: hit, shortCircuit: true };
        }
        if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
            const hit = tryFile(new URL(specifier, context.parentURL).href);
            if (hit) return { url: hit, shortCircuit: true };
        }
        return nextResolve(specifier, context);
    },
});
