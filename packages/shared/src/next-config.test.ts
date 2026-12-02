import { describe, expect, it } from "vitest";

import { mergeNextConfig } from "./next-config.mjs";

describe("mergeNextConfig", () => {
    it("merges nested plain objects from every part", () => {
        const base = { reactStrictMode: true, experimental: { staleTimes: { dynamic: 300 } } };
        const merged = mergeNextConfig(
            base,
            { experimental: { turbopackGc: true } },
            { compress: false, experimental: { staleTimes: { static: 300 } } },
        );
        expect(merged).toEqual({
            reactStrictMode: true,
            compress: false,
            experimental: { staleTimes: { dynamic: 300, static: 300 }, turbopackGc: true },
        });
    });

    it("throws when two parts set the same leaf, naming the key path", () => {
        expect(() => mergeNextConfig({ experimental: { turbopackGc: false } }, { experimental: { turbopackGc: true } })).toThrow(
            "experimental.turbopackGc",
        );
        expect(() => mergeNextConfig({ compress: true }, {}, { compress: true })).toThrow("`compress`");
    });

    it("treats arrays and functions as leaves and refuses to merge an object into a leaf", () => {
        const headers = async () => [];
        expect(() => mergeNextConfig({ allowedDevOrigins: ["a"] }, { allowedDevOrigins: ["b"] })).toThrow("allowedDevOrigins");
        expect(() => mergeNextConfig({ headers }, { headers })).toThrow("headers");
        expect(() => mergeNextConfig({ images: ["x"] }, { images: { minimumCacheTTL: 60 } })).toThrow("images");
    });

    it("ignores undefined values and empty or missing parts, and never mutates its inputs", () => {
        const base = { experimental: { a: 1 } };
        const part = { experimental: { b: 2 }, deploymentId: undefined };
        const merged = mergeNextConfig(base, part, {}, undefined);
        expect(merged).toEqual({ experimental: { a: 1, b: 2 } });
        expect(base).toEqual({ experimental: { a: 1 } });
        expect(part.experimental).toEqual({ b: 2 });
        expect(merged.experimental).not.toBe(base.experimental);
    });

    it("lets a part fill a key another part left undefined", () => {
        expect(mergeNextConfig({ deploymentId: undefined }, { deploymentId: "v1" })).toEqual({ deploymentId: "v1" });
    });
});
