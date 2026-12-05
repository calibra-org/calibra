import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * PLAN §4 P4 ACCEPTANCE "no stub PSP name anywhere" (analysis 08 §0.2): three gateways in the
 * shared registry are stubs that the API refuses at payment time, so no file of the landing names
 * them, in Latin or in Persian. The pattern is assembled from pieces so this file does not match it.
 */
const STUB_NAMES = new RegExp(
    [
        ["ID", "Pay"],
        ["Next", "Pay"],
        ["Pay", "\\.ir"],
        ["آیدی‌", "پی"],
        ["نکست‌", "پی"],
    ]
        .map((parts) => parts.join(""))
        .join("|"),
);

const APP = path.resolve(import.meta.dirname, "../..");
const SKIP = new Set(["node_modules", ".next", "test-results", "playwright-report"]);

/** Every text file of the app, outside build output and dependencies. */
function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        if (SKIP.has(name)) return [];
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) return files(full);
        return /\.(tsx?|mjs|json|css|md)$/.test(name) ? [full] : [];
    });
}

describe("claims", () => {
    it("names no stub payment gateway anywhere in the app", () => {
        const hits = files(APP).filter((file) => STUB_NAMES.test(readFileSync(file, "utf8")));
        expect(hits.map((file) => path.relative(APP, file))).toEqual([]);
    });
});
