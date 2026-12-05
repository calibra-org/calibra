import { readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { orderTabs, provinceOrders } from "#/mocks/demo-shop";

import { activeProvinces, heatBands, heatScale, incomingProvince, mapTotals, provinceFills, topProvinces } from "./map-data";

const FILE = path.join(import.meta.dirname, "../../../public/data/iran-provinces.json");
const raw = readFileSync(FILE);
const geometry = JSON.parse(raw.toString("utf8")) as {
    viewBox: string;
    provinces: { id: string; c: [number, number]; d: string }[];
};

describe("province geometry (public/data/iran-provinces.json)", () => {
    it("stays within the 12 KB gzip budget (PLAN §4 P4.6)", () => {
        expect(gzipSync(raw).length).toBeLessThanOrEqual(12 * 1024);
    });

    it("has the 31 ISO 3166-2:IR provinces, each one closed integer path with its centroid inside the view box", () => {
        const [, , width = 0, height = 0] = geometry.viewBox.split(" ").map(Number);
        expect(geometry.provinces.map((province) => province.id).sort()).toEqual(
            Array.from({ length: 31 }, (_, i) => `IR-${String(i + 1).padStart(2, "0")}`),
        );
        for (const province of geometry.provinces) {
            expect(province.d).toMatch(/^M\d+ \d+l[-\d ]+z$/);
            expect(province.c[0]).toBeGreaterThan(0);
            expect(province.c[0]).toBeLessThan(width);
            expect(province.c[1]).toBeGreaterThan(0);
            expect(province.c[1]).toBeLessThan(height);
        }
    });

    it("knows every province the demo has orders from", () => {
        const ids = new Set(geometry.provinces.map((province) => province.id));
        for (const code of Object.keys(provinceOrders)) expect(ids.has(code)).toBe(true);
    });
});

describe("chapter 4's numbers", () => {
    it("adds up to every order the shop has taken (chapter 2's «همه» tab), #1048 included", () => {
        expect(mapTotals.orders.after).toBe(orderTabs.all);
        expect(mapTotals.orders.before).toBe(orderTabs.all - 1);
        expect(incomingProvince.after - incomingProvince.before).toBe(1);
    });

    it("fills smallest first and Tehran last", () => {
        const ranks = Object.entries(provinceFills).sort(([, a], [, b]) => a.rank - b.rank);
        expect(ranks).toHaveLength(activeProvinces);
        expect(ranks.at(-1)?.[0]).toBe(incomingProvince.code);
        expect(topProvinces[0]?.code).toBe(incomingProvince.code);
    });

    it("builds the admin's contiguous integer bands across the ramp, darkest for the top", () => {
        for (let i = 1; i < heatBands.length; i++) expect(heatBands[i]?.from).toBe((heatBands[i - 1]?.to ?? 0) + 1);
        expect(heatBands.map((band) => band.step)).toEqual([1, 2, 3, 4, 5]);
        expect(provinceFills[incomingProvince.code]?.step).toBe(5);
    });

    it("paints nothing for an empty dataset and one full-ramp band for a single value", () => {
        expect(heatScale([0, 0]).bands).toEqual([]);
        expect(heatScale([3, 3, 3]).bands).toEqual([{ from: 3, to: 3, step: 5 }]);
    });
});
