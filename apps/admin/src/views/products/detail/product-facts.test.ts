import { describe, expect, it } from "vitest";

import en from "../../../../messages/en.json";
import fa from "../../../../messages/fa.json";

import {
    adjustPrice,
    isSaleLive,
    missingVersions,
    outdatedVersions,
    saleSchedule,
    stockAttention,
    versionLabel,
    versionsStockSummary,
} from "./product-facts";
import {
    emptyProductDetailValues,
    emptyStock,
    PRODUCT_ERROR_KEYS,
    type ProductDetailFormValues,
    productDetailSchema,
    type VersionDraft,
} from "./schema";

const NOW = Date.parse("2026-12-03T12:00:00Z");

describe("saleSchedule", () => {
    it("reads both ends, one end, none, and an ended sale", () => {
        expect(saleSchedule(null, null, null, NOW)).toEqual({ kind: "none" });
        expect(saleSchedule(90, null, null, NOW)).toEqual({ kind: "always" });
        expect(saleSchedule(90, "2026-12-01T00:00:00Z", "2026-12-10T00:00:00Z", NOW)).toEqual({
            kind: "between",
            from: "2026-12-01T00:00:00Z",
            to: "2026-12-10T00:00:00Z",
        });
        expect(saleSchedule(90, "2026-12-05T00:00:00Z", null, NOW)).toEqual({ kind: "from", from: "2026-12-05T00:00:00Z" });
        expect(saleSchedule(90, null, "2026-12-10T00:00:00Z", NOW)).toEqual({ kind: "until", to: "2026-12-10T00:00:00Z" });
        expect(saleSchedule(90, null, "2026-11-30T20:40:05Z", NOW)).toEqual({ kind: "ended", to: "2026-11-30T20:40:05Z" });
    });

    it("knows whether the sale is in force now", () => {
        expect(isSaleLive(saleSchedule(90, "2026-12-05T00:00:00Z", null, NOW), "2026-12-05T00:00:00Z", NOW)).toBe(false);
        expect(isSaleLive(saleSchedule(90, null, "2026-12-10T00:00:00Z", NOW), null, NOW)).toBe(true);
        expect(isSaleLive(saleSchedule(90, null, "2026-11-01T00:00:00Z", NOW), null, NOW)).toBe(false);
    });
});

describe("versionLabel", () => {
    it("joins term names in pin order, «مشکی / ۱۲۸GB»", () => {
        expect(
            versionLabel(
                [
                    { attributeId: 6, termId: 25 },
                    { attributeId: 7, termId: 70 },
                ],
                { 25: "مشکی", 70: "۱۲۸GB" },
            ),
        ).toBe("مشکی / ۱۲۸GB");
    });

    it("is null while a term name is unknown, never «نسخهٔ #981»", () => {
        expect(versionLabel([{ attributeId: 6, termId: 99 }], {})).toBeNull();
        expect(versionLabel([], {})).toBeNull();
    });

    it("names an «any» pin by its attribute", () => {
        expect(versionLabel([{ attributeId: 6, termId: null }], {}, { 6: "رنگ" }, "هر مقدار")).toBe("رنگ: هر مقدار");
    });
});

const version = (key: string, overrides: Partial<VersionDraft> = {}): VersionDraft => ({
    key,
    id: Number(key.replace(/\D/g, "")) || null,
    pins: [{ attributeId: 6, termId: 25 }],
    sku: null,
    regularPriceMinor: 100,
    salePriceMinor: null,
    saleStartsAt: null,
    saleEndsAt: null,
    status: "active",
    imageMediaId: null,
    weightGrams: null,
    lengthMm: null,
    widthMm: null,
    heightMm: null,
    stock: { ...emptyStock(), manageStock: true, quantity: 10, persisted: true },
    ...overrides,
});

describe("stock attention", () => {
    it("is out at zero without backorders, low at or under the threshold", () => {
        const base = { ...emptyStock(), manageStock: true, persisted: true };
        expect(stockAttention({ ...base, quantity: 0 }, 5)).toBe("out");
        expect(stockAttention({ ...base, quantity: 0, backorders: "yes" }, 5)).toBe("ok");
        expect(stockAttention({ ...base, quantity: 2, lowStockThreshold: 3 }, 5)).toBe("low");
        expect(stockAttention({ ...base, quantity: 6 }, 5)).toBe("ok");
        expect(stockAttention({ ...emptyStock(), stockStatus: "outofstock" }, 5)).toBe("out");
    });

    it("sums the versions' stock and counts the ones that need attention (archived ignored)", () => {
        const rows = [
            version("v:1", { stock: { ...emptyStock(), manageStock: true, quantity: 45, persisted: true } }),
            version("v:2", { stock: { ...emptyStock(), manageStock: true, quantity: 2, lowStockThreshold: 3, persisted: true } }),
            version("v:3", { status: "archived", stock: { ...emptyStock(), manageStock: true, quantity: 0, persisted: true } }),
        ];
        expect(versionsStockSummary(rows, 5)).toEqual({ total: 47, low: 1, out: 0, tracked: 2 });
    });
});

describe("missing and outdated versions", () => {
    const links: ProductDetailFormValues["attributeLinks"] = [
        { attributeId: 6, position: 0, visible: true, usedForVariation: true, displayType: "dropdown", termIds: [25, 26] },
    ];

    it("adds a «جدید» row per uncovered combination, priced like the first priced version", () => {
        const added = missingVersions(links, [version("v:1")]);
        expect(added).toHaveLength(1);
        expect(added[0]).toMatchObject({
            id: null,
            key: "new:6-26",
            pins: [{ attributeId: 6, termId: 26 }],
            regularPriceMinor: 100,
            status: "active",
        });
        expect(added[0]?.stock).toMatchObject({ manageStock: true, quantity: 0, persisted: false });
    });

    it("starts a new row as a draft when nothing is priced yet", () => {
        expect(missingVersions(links, [])[0]).toMatchObject({ regularPriceMinor: null, status: "draft" });
    });

    it("finds versions whose value was dropped", () => {
        const gone = version("v:2", { pins: [{ attributeId: 6, termId: 99 }] });
        expect(outdatedVersions(links, [version("v:1"), gone]).map((row) => row.key)).toEqual(["v:2"]);
    });
});

describe("adjustPrice", () => {
    it("sets, or moves by a percentage (rounded, never negative)", () => {
        expect(adjustPrice(1000, { mode: "set", amount: 2500.4 })).toBe(2500);
        expect(adjustPrice(1000, { mode: "percent", percent: -10 })).toBe(900);
        expect(adjustPrice(null, { mode: "percent", percent: 10 })).toBeNull();
        expect(adjustPrice(1000, { mode: "percent", percent: -200 })).toBe(0);
    });
});

describe("validation messages are i18n keys", () => {
    const valid = (): ProductDetailFormValues => ({ ...emptyProductDetailValues(), name: "گوشی", slug: "گوشی" });
    const messages = (values: ProductDetailFormValues) =>
        Object.fromEntries(
            (productDetailSchema.safeParse(values).error?.issues ?? []).map((issue) => [issue.path.join("."), issue.message]),
        );

    it("names the field and the reason", () => {
        expect(messages({ ...valid(), name: " " })).toEqual({ name: "name_required" });
        expect(messages({ ...valid(), regularPriceMinor: 100, salePriceMinor: 150 })).toEqual({
            salePriceMinor: "sale_price_must_be_below_regular",
        });
        expect(messages({ ...valid(), status: "publish" })).toEqual({ regularPriceMinor: "price_required_to_publish" });
        expect(messages({ ...valid(), type: "variable", versions: [version("v:1", { regularPriceMinor: null })] })).toEqual({
            "versions.0.regularPriceMinor": "version_price_required",
        });
    });

    it("has fa and en text for every key", () => {
        for (const key of PRODUCT_ERROR_KEYS) {
            expect(fa.Products.record.errors[key]).toBeTruthy();
            expect(en.Products.record.errors[key]).toBeTruthy();
        }
    });
});
