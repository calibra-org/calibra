import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { RAIL_GROUPS } from "#/components/rails/rail-logos";
import { order1048, ordersList, shippingMethods } from "#/mocks/demo-shop";

/**
 * PLAN §4 P4 ACCEPTANCE "no stub PSP name anywhere" (analysis 08 §0.2): three gateways in the
 * shared registry are stubs that the API refuses at payment time, so no file of the landing names
 * them, in Latin or in Persian, by display name or by registry code (`providerBrands[code]` would
 * print the name and logo at render time). The patterns are assembled from pieces so this file does
 * not match them.
 */
const STUB_CODES = [
    ["id", "pay"],
    ["next", "pay"],
    ["pay", "ir"],
].map((parts) => parts.join(""));

const STUB_NAMES = new RegExp(
    [
        ...STUB_CODES.map((code) => `\\b${code}\\b`),
        ["ID", "Pay"].join(""),
        ["Next", "Pay"].join(""),
        ["Pay", "\\.ir"].join(""),
        ["آیدی‌", "پی"].join(""),
        ["نکست‌", "پی"].join(""),
        ["پی‌دات‌", "آی‌آر"].join(""),
    ].join("|"),
    "i",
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

/** Every provider code the landing hands to the shared logo registry. */
function providerCodes(): string[] {
    return [
        ...RAIL_GROUPS.flatMap((group) => group.logos.map((logo) => logo.code)),
        ...shippingMethods.map((method) => method.logo),
        order1048.payment.provider,
        order1048.shipping.carrier,
        order1048.sms.provider,
        ...ordersList.map((row) => row.payment.method),
    ];
}

describe("claims", () => {
    it("names no stub payment gateway anywhere in the app", () => {
        const hits = files(APP).filter((file) => STUB_NAMES.test(readFileSync(file, "utf8")));
        expect(hits.map((file) => path.relative(APP, file))).toEqual([]);
    });

    it("hands no stub gateway's code to the provider registry", () => {
        const codes = providerCodes().map((code) => code.toLowerCase());
        expect(codes.filter((code) => STUB_CODES.includes(code))).toEqual([]);
    });
});
