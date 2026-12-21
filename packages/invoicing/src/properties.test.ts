import { describe, expect, it } from "vitest";

import { computeInvoice, tryComputeInvoice } from "./compute";
import { INVOICE_STEP } from "./limits";
import type { InvoiceDiscount, InvoiceInput, InvoiceLineInput } from "./types";

/**
 * Property-style runs (design §12): seeded random documents, every §3.2 invariant checked on each.
 * A fixed seed keeps a failure reproducible; the failing seed and index are in the message.
 */

const RUNS = 5_000;
const SEED = 0x5a1e5;

/** mulberry32: a tiny, well-mixed 32-bit PRNG. */
function prng(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
}

function randomDocument(random: () => number): InvoiceInput {
    const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
    const pick = <T>(values: readonly T[]): T => values[int(0, values.length - 1)]!;
    const money = (maxToman: number) => int(0, maxToman) * INVOICE_STEP;
    /** Rates people actually use, plus odd ones to reach rounding corners. */
    const rate = () => pick([0, 0, 900, 1000, 1000, 1000, int(0, 10_000)]);
    const priceScale = pick([1_000, 100_000, 10_000_000, 1_000_000_000]);

    const lines: InvoiceLineInput[] = Array.from({ length: pick([0, 1, 2, 3, 5, 8, 20, int(0, 60)]) }, () => {
        const kind = random() < 0.5 ? "product" : "custom";
        const quantityMilli = kind === "product" ? int(1, 50) * 1000 : pick([int(1, 50) * 1000, int(1, 50_000)]);
        const unitPrice = money(priceScale);
        const base = Math.round((unitPrice * quantityMilli) / 1000);
        const discount = randomDiscount(random, int, Math.floor(base / INVOICE_STEP) - 1);
        return { kind, quantityMilli, unitPrice, discount, taxRateBp: rate() };
    });
    return {
        lines,
        discount: randomDiscount(random, int, 0),
        shippingAmount: random() < 0.5 ? 0 : money(500_000),
        taxEnabled: random() < 0.8,
        pricesIncludeTax: random() < 0.5,
    };
}

/** A discount; a fixed one stays within `maxUnits` steps (0 = only zero, so it never exceeds). */
function randomDiscount(random: () => number, int: (min: number, max: number) => number, maxUnits: number): InvoiceDiscount {
    const roll = random();
    if (roll < 0.35) return { kind: "none", value: 0 };
    if (roll < 0.7) return { kind: "percent", value: random() < 0.2 ? 10_000 : int(0, 10_000) };
    return { kind: "fixed", value: int(0, Math.max(0, maxUnits)) * INVOICE_STEP };
}

/** Rebuilds `value` with its object keys in a shuffled order, recursively. */
function shuffleKeys<T>(value: T, random: () => number): T {
    if (Array.isArray(value)) return value.map((item) => shuffleKeys(item, random)) as T;
    if (value === null || typeof value !== "object") return value;
    const entries = Object.entries(value);
    for (let i = entries.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [entries[i], entries[j]] = [entries[j]!, entries[i]!];
    }
    return Object.fromEntries(entries.map(([key, item]) => [key, shuffleKeys(item, random)])) as T;
}

/** Fixed document discounts are drawn against the real subtotal, so most of them apply. */
function withDocumentDiscount(input: InvoiceInput, random: () => number): InvoiceInput {
    if (input.discount.kind !== "fixed") return input;
    const subtotal = computeInvoice({ ...input, discount: { kind: "none", value: 0 } }).subtotal;
    const units = Math.floor((random() * subtotal) / INVOICE_STEP);
    return { ...input, discount: { kind: "fixed", value: random() < 0.1 ? subtotal : units * INVOICE_STEP } };
}

describe(`computeInvoice: ${RUNS} random documents`, () => {
    const random = prng(SEED);
    const documents = Array.from({ length: RUNS }, () => withDocumentDiscount(randomDocument(random), random));

    it("every input of the generator is accepted", () => {
        documents.forEach((input, index) => {
            const result = tryComputeInvoice(input);
            expect(result.ok, `document ${index}: ${JSON.stringify(!result.ok && result.issues)}`).toBe(true);
        });
    });

    it("holds every §3.2 invariant", () => {
        documents.forEach((input, index) => {
            const result = computeInvoice(input);
            const where = `seed ${SEED}, document ${index}`;
            const inclusive = input.pricesIncludeTax;
            const amounts = [result.subtotal, result.discountTotal, result.taxTotal, result.shippingTotal, result.grandTotal];
            let shares = 0;
            let totals = 0;
            let lineDiscounts = 0;
            let tax = 0;
            let subtotal = 0;
            result.lines.forEach((row, i) => {
                amounts.push(...Object.values(row));
                expect(row.net, where).toBe(row.base - row.lineDiscount);
                expect(row.taxable, where).toBe(row.net - row.invoiceDiscountShare);
                expect(row.total, where).toBe(row.taxable + (inclusive ? 0 : row.tax));
                expect(row.invoiceDiscountShare, where).toBeLessThanOrEqual(row.net);
                if (!input.taxEnabled || input.lines[i]!.taxRateBp === 0) expect(row.tax, where).toBe(0);
                shares += row.invoiceDiscountShare;
                totals += row.total;
                lineDiscounts += row.lineDiscount;
                tax += row.tax;
                subtotal += row.net;
            });
            for (const amount of amounts) {
                expect(amount >= 0 && amount % INVOICE_STEP === 0 && Number.isSafeInteger(amount), where).toBe(true);
            }
            expect(shares, where).toBe(result.discountTotal);
            expect(subtotal, where).toBe(result.subtotal);
            expect(lineDiscounts, where).toBe(result.lineDiscountTotal);
            expect(tax, where).toBe(result.taxTotal);
            expect(totals + result.shippingTotal, where).toBe(result.grandTotal);
            const expected = result.subtotal - result.discountTotal + (inclusive ? 0 : result.taxTotal) + result.shippingTotal;
            expect(result.grandTotal, where).toBe(expected);
            expect(result.shippingTotal, where).toBe(input.shippingAmount);
        });
    });

    it("allocates each line within one step of its exact pro-rata quota", () => {
        documents.forEach((input, index) => {
            const result = computeInvoice(input);
            const units = BigInt(result.discountTotal / INVOICE_STEP);
            const weight = BigInt(result.subtotal / INVOICE_STEP);
            if (weight === 0n) return;
            result.lines.forEach((row) => {
                const exact = units * BigInt(row.net / INVOICE_STEP);
                const floor = exact / weight;
                const share = BigInt(row.invoiceDiscountShare / INVOICE_STEP);
                const ceil = exact % weight === 0n ? floor : floor + 1n;
                expect(share >= floor && share <= ceil, `document ${index}`).toBe(true);
            });
        });
    });

    it("does not depend on the input's key order", () => {
        const shuffle = prng(SEED + 1);
        documents.forEach((input, index) => {
            expect(computeInvoice(shuffleKeys(input, shuffle)), `document ${index}`).toEqual(computeInvoice(input));
        });
    });

    it("tax-inclusive extraction never exceeds the exact share of the rate", () => {
        documents
            .filter((input) => input.pricesIncludeTax && input.taxEnabled)
            .forEach((input, index) => {
                const result = computeInvoice(input);
                result.lines.forEach((row, i) => {
                    const rate = input.lines[i]!.taxRateBp;
                    const exact = (row.taxable * rate) / (10_000 + rate);
                    expect(Math.abs(row.tax - exact), `document ${index}`).toBeLessThanOrEqual(INVOICE_STEP / 2 + 1e-6);
                });
            });
    });
});
