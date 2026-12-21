import { describe, expect, it } from "vitest";

import { encodeQr, QR_QUIET_ZONE, qrSvg } from "./qr";

/** A realistic invoice link: a long custom domain plus the 22-character token. */
const LONG_LINK = "https://www.a-rather-long-shop-domain-name.com/i/AbCdEfGhIjKlMnOpQrStUv";
const SHORT_LINK = "https://volta.raayti.com/i/AbCdEfGhIjKlMnOpQrStUv";

describe("encodeQr", () => {
    it("sizes the matrix by the version plus the quiet zone", () => {
        for (const text of [SHORT_LINK, LONG_LINK]) {
            const qr = encodeQr(text);
            expect(qr.size).toBe(17 + 4 * qr.version + 2 * QR_QUIET_ZONE);
            expect(qr.modules).toHaveLength(qr.size);
            for (const row of qr.modules) expect(row).toHaveLength(qr.size);
        }
    });

    it("fits a typical link in a small version at level M", () => {
        expect(encodeQr(SHORT_LINK).version).toBeLessThanOrEqual(4);
        expect(encodeQr(LONG_LINK).version).toBeLessThanOrEqual(5);
    });

    it("keeps the quiet zone light and draws the finder patterns", () => {
        const { size, modules } = encodeQr(SHORT_LINK);
        for (let i = 0; i < size; i += 1) {
            for (let q = 0; q < QR_QUIET_ZONE; q += 1) {
                expect(modules[q]![i]).toBe(false);
                expect(modules[i]![q]).toBe(false);
                expect(modules[size - 1 - q]![i]).toBe(false);
                expect(modules[i]![size - 1 - q]).toBe(false);
            }
        }
        const finder = (row: number, col: number) => {
            for (let d = 0; d < 7; d += 1) {
                expect(modules[row]![col + d]).toBe(true);
                expect(modules[row + 6]![col + d]).toBe(true);
                expect(modules[row + d]![col]).toBe(true);
                expect(modules[row + d]![col + 6]).toBe(true);
            }
            expect(modules[row + 1]![col + 1]).toBe(false);
            expect(modules[row + 3]![col + 3]).toBe(true);
        };
        const far = size - QR_QUIET_ZONE - 7;
        finder(QR_QUIET_ZONE, QR_QUIET_ZONE);
        finder(QR_QUIET_ZONE, far);
        finder(far, QR_QUIET_ZONE);
    });

    it("is deterministic", () => {
        expect(encodeQr(LONG_LINK)).toEqual(encodeQr(LONG_LINK));
    });
});

describe("qrSvg", () => {
    it("draws exactly the dark modules, one run per stretch of a row", () => {
        const { size, modules } = encodeQr(SHORT_LINK);
        const svg = qrSvg(SHORT_LINK);
        expect(svg).toContain(`viewBox="0 0 ${size} ${size}"`);
        const runs = [...svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)];
        const drawn = new Set<string>();
        for (const [, x, y, width] of runs) {
            for (let i = 0; i < Number(width); i += 1) drawn.add(`${Number(x) + i},${y}`);
        }
        const dark = new Set<string>();
        modules.forEach((row, y) => row.forEach((on, x) => on && dark.add(`${x},${y}`)));
        expect(drawn).toEqual(dark);
    });
});
