import { describe, expect, it } from "vitest";

import { INVOICE_LIMITS } from "./limits";
import type { InvoiceInput, InvoiceLineInput } from "./types";
import { validateInvoiceInput } from "./validate";

const none = { kind: "none", value: 0 } as const;

function line(overrides: Partial<InvoiceLineInput> = {}): InvoiceLineInput {
    return {
        kind: "custom",
        quantityMilli: 1000,
        unitPrice: 100_000,
        discount: none,
        taxRateBp: 1000,
        name: "نصب",
        ...overrides,
    };
}

function doc(lines: InvoiceLineInput[], overrides: Partial<InvoiceInput> = {}): InvoiceInput {
    return { lines, discount: none, shippingAmount: 0, taxEnabled: true, pricesIncludeTax: false, ...overrides };
}

describe("validateInvoiceInput", () => {
    it("accepts a valid document for save and send", () => {
        expect(validateInvoiceInput(doc([line()]))).toEqual([]);
        expect(validateInvoiceInput(doc([line()]), { purpose: "send" })).toEqual([]);
    });

    it("lets a draft save with no lines and a zero total", () => {
        expect(validateInvoiceInput(doc([]))).toEqual([]);
        expect(validateInvoiceInput(doc([line({ unitPrice: 0 })]))).toEqual([]);
    });

    it("refuses to send an empty document, then a zero total", () => {
        expect(validateInvoiceInput(doc([]), { purpose: "send" })).toEqual([
            { code: "E_SALES_INVOICE_EMPTY", field: "lines", min: 1 },
        ]);
        expect(validateInvoiceInput(doc([line({ unitPrice: 0 })]), { purpose: "send" })).toEqual([
            { code: "E_SALES_INVOICE_TOTAL_ZERO", field: "grandTotal" },
        ]);
    });

    it("sends a shipping-only total once there is a line", () => {
        expect(validateInvoiceInput(doc([line({ unitPrice: 0 })], { shippingAmount: 10 }), { purpose: "send" })).toEqual([]);
    });

    it("allows 200 lines and refuses 201", () => {
        expect(validateInvoiceInput(doc(Array.from({ length: 200 }, () => line())))).toEqual([]);
        expect(validateInvoiceInput(doc(Array.from({ length: 201 }, () => line())))).toEqual([
            { code: "E_SALES_INVOICE_LINE_LIMIT", field: "lines", max: 200 },
        ]);
    });

    it.each([
        [
            "unit price above 10¹²",
            { unitPrice: 1_000_000_000_010 },
            { code: "E_SALES_INVOICE_OUT_OF_RANGE", field: "unitPrice", min: 0, max: 1_000_000_000_000 },
        ],
        [
            "negative unit price",
            { unitPrice: -10 },
            { code: "E_SALES_INVOICE_OUT_OF_RANGE", field: "unitPrice", min: 0, max: 1_000_000_000_000 },
        ],
        ["unit price off the 10-Rial grid", { unitPrice: 105 }, { code: "E_SALES_INVOICE_AMOUNT_STEP", field: "unitPrice" }],
        ["fractional unit price", { unitPrice: 10.5 }, { code: "E_SALES_INVOICE_INVALID_NUMBER", field: "unitPrice" }],
        ["NaN unit price", { unitPrice: Number.NaN }, { code: "E_SALES_INVOICE_INVALID_NUMBER", field: "unitPrice" }],
        [
            "zero quantity",
            { quantityMilli: 0 },
            { code: "E_SALES_INVOICE_OUT_OF_RANGE", field: "quantityMilli", min: 1, max: 1_000_000_000 },
        ],
        [
            "quantity above a million",
            { quantityMilli: 1_000_000_001 },
            { code: "E_SALES_INVOICE_OUT_OF_RANGE", field: "quantityMilli", min: 1, max: 1_000_000_000 },
        ],
        [
            "fractional product quantity",
            { kind: "product", quantityMilli: 1500 },
            { code: "E_SALES_INVOICE_QUANTITY_FRACTION", field: "quantityMilli" },
        ],
        [
            "tax rate above 100 %",
            { taxRateBp: 10_001 },
            { code: "E_SALES_INVOICE_OUT_OF_RANGE", field: "taxRateBp", min: 0, max: 10_000 },
        ],
        [
            "percent above 100 %",
            { discount: { kind: "percent", value: 10_001 } },
            { code: "E_SALES_INVOICE_OUT_OF_RANGE", field: "discount", min: 0, max: 10_000 },
        ],
        [
            "fixed discount off the grid",
            { discount: { kind: "fixed", value: 5 } },
            { code: "E_SALES_INVOICE_AMOUNT_STEP", field: "discount" },
        ],
        [
            "unknown discount kind",
            { discount: { kind: "bogus", value: 0 } },
            { code: "E_SALES_INVOICE_INVALID_NUMBER", field: "discount" },
        ],
        ["unknown line kind", { kind: "service" }, { code: "E_SALES_INVOICE_INVALID_NUMBER", field: "kind" }],
        ["blank name", { name: "   " }, { code: "E_SALES_INVOICE_TEXT_LENGTH", field: "name", min: 1, max: 255 }],
        [
            "name of 256 characters",
            { name: "ک".repeat(256) },
            { code: "E_SALES_INVOICE_TEXT_LENGTH", field: "name", min: 1, max: 255 },
        ],
        ["unit of 25 characters", { unit: "م".repeat(25) }, { code: "E_SALES_INVOICE_TEXT_LENGTH", field: "unit", max: 24 }],
        ["note of 501 characters", { note: "x".repeat(501) }, { code: "E_SALES_INVOICE_TEXT_LENGTH", field: "note", max: 500 }],
        [
            "fixed discount above the row",
            { discount: { kind: "fixed", value: 100_010 } },
            { code: "E_SALES_INVOICE_DISCOUNT_EXCEEDS", field: "discount" },
        ],
    ])("refuses a line with %s", (_label, overrides, issue) => {
        const lines = [line(), line(overrides as Partial<InvoiceLineInput>)];
        expect(validateInvoiceInput(doc(lines))).toEqual([{ ...issue, line: 1 }]);
    });

    it("accepts the bounds themselves", () => {
        const bounds = line({
            unitPrice: INVOICE_LIMITS.unitPrice.max,
            quantityMilli: 1,
            taxRateBp: 10_000,
            discount: { kind: "percent", value: 10_000 },
            name: "ک".repeat(255),
            unit: "م".repeat(24),
            note: "x".repeat(500),
        });
        expect(validateInvoiceInput(doc([bounds, line({ kind: "product", quantityMilli: 1_000_000_000 })]))).toEqual([]);
    });

    it("counts characters by code point, as varchar does", () => {
        expect(validateInvoiceInput(doc([line({ name: "😀".repeat(255) })]))).toEqual([]);
    });

    it("checks the document discount and the shipping amount", () => {
        expect(validateInvoiceInput(doc([line()], { discount: { kind: "percent", value: -1 }, shippingAmount: 15 }))).toEqual([
            { code: "E_SALES_INVOICE_OUT_OF_RANGE", field: "discount", min: 0, max: 10_000 },
            { code: "E_SALES_INVOICE_AMOUNT_STEP", field: "shippingAmount" },
        ]);
    });

    it("requires a `none` discount to carry zero", () => {
        expect(validateInvoiceInput(doc([line({ discount: { kind: "none", value: 7 } })]))).toEqual([
            { code: "E_SALES_INVOICE_OUT_OF_RANGE", field: "discount", line: 0, min: 0, max: 0 },
        ]);
        expect(validateInvoiceInput(doc([line()], { discount: { kind: "none", value: -3 } }))).toEqual([
            { code: "E_SALES_INVOICE_OUT_OF_RANGE", field: "discount", min: 0, max: 0 },
        ]);
        expect(validateInvoiceInput(doc([line()], { discount: { kind: "none", value: Number.NaN } }))).toEqual([
            { code: "E_SALES_INVOICE_INVALID_NUMBER", field: "discount" },
        ]);
    });

    it("saves a draft whose rows were all deleted while a fixed document discount remains", () => {
        const empty = doc([], { discount: { kind: "fixed", value: 50_000 } });
        expect(validateInvoiceInput(empty)).toEqual([]);
        expect(validateInvoiceInput(empty, { purpose: "send" })).toEqual([
            { code: "E_SALES_INVOICE_EMPTY", field: "lines", min: 1 },
        ]);
    });

    it("reports an empty send next to other issues", () => {
        expect(validateInvoiceInput(doc([], { shippingAmount: 15 }), { purpose: "send" })).toEqual([
            { code: "E_SALES_INVOICE_AMOUNT_STEP", field: "shippingAmount" },
            { code: "E_SALES_INVOICE_EMPTY", field: "lines", min: 1 },
        ]);
    });

    it("reports range issues before math, so a bad price never reaches the discount check", () => {
        expect(validateInvoiceInput(doc([line({ unitPrice: 15, discount: { kind: "fixed", value: 1_000_000 } })]))).toEqual([
            { code: "E_SALES_INVOICE_AMOUNT_STEP", field: "unitPrice", line: 0 },
        ]);
    });
});
