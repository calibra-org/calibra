import { describe, expect, it } from "vitest";

import { allocate, computeInvoice, InvoiceInputError, roundToStep, tryComputeInvoice, wholeTomanPrice } from "./compute";
import type { InvoiceInput, InvoiceLineInput } from "./types";

const none = { kind: "none", value: 0 } as const;

function line(overrides: Partial<InvoiceLineInput> = {}): InvoiceLineInput {
    return { kind: "custom", quantityMilli: 1000, unitPrice: 100_000, discount: none, taxRateBp: 0, ...overrides };
}

function doc(lines: InvoiceLineInput[], overrides: Partial<InvoiceInput> = {}): InvoiceInput {
    return { lines, discount: none, shippingAmount: 0, taxEnabled: true, pricesIncludeTax: false, ...overrides };
}

/** The design's worked example (`docs/invoices.md` §3.3). */
const worked = (pricesIncludeTax: boolean): InvoiceInput =>
    doc(
        [
            line({
                kind: "product",
                quantityMilli: 2000,
                unitPrice: 1_500_000,
                discount: { kind: "percent", value: 1000 },
                taxRateBp: 1000,
            }),
            line({ quantityMilli: 3000, unitPrice: 450_000, discount: { kind: "fixed", value: 50_000 }, taxRateBp: 1000 }),
            line({ quantityMilli: 1000, unitPrice: 800_000 }),
        ],
        { discount: { kind: "fixed", value: 100_000 }, shippingAmount: 400_000, pricesIncludeTax },
    );

describe("computeInvoice: the worked example (§3.3)", () => {
    it("exclusive: tax on top, 5,491,670 Rial", () => {
        const result = computeInvoice(worked(false));
        expect(result.lines).toEqual([
            {
                base: 3_000_000,
                lineDiscount: 300_000,
                net: 2_700_000,
                invoiceDiscountShare: 56_250,
                taxable: 2_643_750,
                tax: 264_380,
                total: 2_908_130,
            },
            {
                base: 1_350_000,
                lineDiscount: 50_000,
                net: 1_300_000,
                invoiceDiscountShare: 27_080,
                taxable: 1_272_920,
                tax: 127_290,
                total: 1_400_210,
            },
            {
                base: 800_000,
                lineDiscount: 0,
                net: 800_000,
                invoiceDiscountShare: 16_670,
                taxable: 783_330,
                tax: 0,
                total: 783_330,
            },
        ]);
        expect(result).toMatchObject({
            subtotal: 4_800_000,
            lineDiscountTotal: 350_000,
            discountTotal: 100_000,
            taxTotal: 391_670,
            shippingTotal: 400_000,
            grandTotal: 5_491_670,
        });
    });

    it("inclusive: tax extracted, 5,100,000 Rial", () => {
        const result = computeInvoice(worked(true));
        expect(result.lines.map((row) => row.tax)).toEqual([240_340, 115_720, 0]);
        expect(result.lines.map((row) => row.total)).toEqual([2_643_750, 1_272_920, 783_330]);
        expect(result).toMatchObject({ taxTotal: 356_060, grandTotal: 5_100_000 });
    });

    it("tax switched off zeroes every row's tax whatever its rate", () => {
        const result = computeInvoice({ ...worked(false), taxEnabled: false });
        expect(result.taxTotal).toBe(0);
        expect(result.grandTotal).toBe(4_800_000 - 100_000 + 400_000);
    });
});

describe("roundToStep: half to even on the 10-Rial grid", () => {
    it.each([
        [264_375n, 1n, 264_380n],
        [264_365n, 1n, 264_360n],
        [127_292n, 1n, 127_290n],
        [127_296n, 1n, 127_300n],
        [5n, 1n, 0n],
        [15n, 1n, 20n],
        [25n, 1n, 20n],
        [0n, 7n, 0n],
        [26_437_500_000n, 1_000_000n, 26_440n],
    ])("%s / %s → %s", (numerator, denominator, expected) => {
        expect(roundToStep(numerator, denominator)).toBe(expected);
    });
});

describe("allocate: largest remainder in 10-Rial units", () => {
    it("matches the worked example", () => {
        expect(allocate(100_000n, [2_700_000n, 1_300_000n, 800_000n])).toEqual([56_250n, 27_080n, 16_670n]);
    });

    it("breaks equal remainders by the larger weight, then the lower position", () => {
        expect(allocate(10n, [100n, 200n, 100n])).toEqual([0n, 10n, 0n]);
        expect(allocate(20n, [10n, 10n, 40n])).toEqual([0n, 0n, 20n]);
        expect(allocate(10n, [100n, 100n, 100n])).toEqual([10n, 0n, 0n]);
        expect(allocate(20n, [100n, 100n, 100n])).toEqual([10n, 10n, 0n]);
    });

    it("gives nothing to a zero-net line", () => {
        expect(allocate(30n, [0n, 10n, 0n, 20n])).toEqual([0n, 10n, 0n, 20n]);
    });

    it("is all zero without a discount or without weight", () => {
        expect(allocate(0n, [100n, 200n])).toEqual([0n, 0n]);
        expect(allocate(0n, [0n, 0n])).toEqual([0n, 0n]);
    });
});

describe("computeInvoice: edge cases", () => {
    it("an empty draft is all zero", () => {
        expect(computeInvoice(doc([]))).toEqual({
            lines: [],
            subtotal: 0,
            lineDiscountTotal: 0,
            discountTotal: 0,
            taxTotal: 0,
            shippingTotal: 0,
            grandTotal: 0,
        });
    });

    it("a document with no lines applies no document discount, fixed or percent", () => {
        expect(computeInvoice(doc([], { discount: { kind: "fixed", value: 50_000 } })).discountTotal).toBe(0);
        expect(computeInvoice(doc([], { discount: { kind: "percent", value: 500 } })).discountTotal).toBe(0);
    });

    it("shipping alone is the total and is never taxed", () => {
        expect(computeInvoice(doc([], { shippingAmount: 50_000 })).grandTotal).toBe(50_000);
    });

    it("a 100 % line discount leaves the row at zero and out of the document discount", () => {
        const result = computeInvoice(
            doc(
                [
                    line({ discount: { kind: "percent", value: 10_000 }, taxRateBp: 1000 }),
                    line({ unitPrice: 300_000, taxRateBp: 1000 }),
                ],
                {
                    discount: { kind: "fixed", value: 30_000 },
                },
            ),
        );
        expect(result.lines[0]).toEqual({
            base: 100_000,
            lineDiscount: 100_000,
            net: 0,
            invoiceDiscountShare: 0,
            taxable: 0,
            tax: 0,
            total: 0,
        });
        expect(result.lines[1]!.invoiceDiscountShare).toBe(30_000);
        expect(result.grandTotal).toBe(270_000 + 27_000);
    });

    it("a document discount equal to the subtotal zeroes every row", () => {
        const result = computeInvoice(
            doc([line({ unitPrice: 120_000, taxRateBp: 900 }), line({ unitPrice: 30_000, taxRateBp: 900 })], {
                discount: { kind: "fixed", value: 150_000 },
                shippingAmount: 20_000,
            }),
        );
        expect(result.lines.map((row) => row.total)).toEqual([0, 0]);
        expect(result.grandTotal).toBe(20_000);
    });

    it("a 100 % document discount equals the subtotal", () => {
        const result = computeInvoice(doc([line({ unitPrice: 123_450 })], { discount: { kind: "percent", value: 10_000 } }));
        expect(result.discountTotal).toBe(123_450);
        expect(result.grandTotal).toBe(0);
    });

    it("a fractional custom quantity rounds the base to the grid", () => {
        const result = computeInvoice(doc([line({ quantityMilli: 2_505, unitPrice: 33_330 })]));
        expect(result.lines[0]!.base).toBe(83_490);
    });

    it("rounds a percent line discount half to even", () => {
        const result = computeInvoice(doc([line({ unitPrice: 1_050, discount: { kind: "percent", value: 5000 } })]));
        expect(result.lines[0]!.lineDiscount).toBe(520);
    });
});

describe("computeInvoice: refusals", () => {
    it("refuses a fixed line discount above the row's base, naming the line", () => {
        const result = tryComputeInvoice(doc([line(), line({ discount: { kind: "fixed", value: 100_010 } })]));
        expect(result).toEqual({ ok: false, issues: [{ code: "E_SALES_INVOICE_DISCOUNT_EXCEEDS", field: "discount", line: 1 }] });
    });

    it("refuses a fixed document discount above the subtotal", () => {
        const result = tryComputeInvoice(doc([line()], { discount: { kind: "fixed", value: 100_010 } }));
        expect(result).toEqual({ ok: false, issues: [{ code: "E_SALES_INVOICE_DISCOUNT_EXCEEDS", field: "discount" }] });
    });

    it("refuses a grand total above 10¹⁴ Rial", () => {
        const lines = Array.from({ length: 101 }, () => line({ unitPrice: 1_000_000_000_000 }));
        const result = tryComputeInvoice(doc(lines));
        expect(result.ok).toBe(false);
        expect(!result.ok && result.issues.map((issue) => issue.code)).toEqual(["E_SALES_INVOICE_TOTAL_TOO_LARGE"]);
    });

    it("refuses a single row whose base passes 10¹⁴ Rial even when a discount would bring it back", () => {
        const result = tryComputeInvoice(
            doc([
                line({
                    unitPrice: 1_000_000_000_000,
                    quantityMilli: 1_000_000_000,
                    discount: { kind: "percent", value: 10_000 },
                }),
            ]),
        );
        expect(!result.ok && result.issues).toEqual([
            { code: "E_SALES_INVOICE_TOTAL_TOO_LARGE", field: "unitPrice", line: 0, max: 100_000_000_000_000 },
        ]);
    });

    it("throws InvoiceInputError carrying the issues", () => {
        expect(() => computeInvoice(doc([line({ unitPrice: 15 })]))).toThrow(InvoiceInputError);
        try {
            computeInvoice(doc([line({ unitPrice: 15 })]));
        } catch (error) {
            expect((error as InvoiceInputError).issues).toEqual([
                { code: "E_SALES_INVOICE_AMOUNT_STEP", field: "unitPrice", line: 0 },
            ]);
        }
    });
});

describe("wholeTomanPrice", () => {
    it.each([
        [0, 0],
        [1_500_000, 1_500_000],
        [900_004, 900_000],
        [900_005, 900_010],
        [900_015, 900_020],
        [900_009, 900_010],
    ])("starts a row priced %i at %i", (catalog, expected) => {
        expect(wholeTomanPrice(catalog)).toBe(expected);
        expect(tryComputeInvoice(doc([line({ unitPrice: wholeTomanPrice(catalog) })])).ok).toBe(true);
    });
});
