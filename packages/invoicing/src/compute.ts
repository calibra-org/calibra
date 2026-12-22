import { inputIssues } from "./checks";
import { BASIS_POINTS, INVOICE_LIMITS, INVOICE_STEP, QUANTITY_SCALE } from "./limits";
import type { InvoiceComputation, InvoiceDiscount, InvoiceInput, InvoiceIssue, InvoiceLineComputation } from "./types";

const STEP = BigInt(INVOICE_STEP);
const BP = BigInt(BASIS_POINTS);
const QTY = BigInt(QUANTITY_SCALE);
const MONEY_MAX = BigInt(INVOICE_LIMITS.money.max);

/** Thrown by {@link computeInvoice} for input the math cannot accept; `issues` says why. */
export class InvoiceInputError extends Error {
    readonly issues: InvoiceIssue[];

    constructor(issues: InvoiceIssue[]) {
        super(`Invalid invoice input: ${issues.map((issue) => issue.code).join(", ")}`);
        this.name = "InvoiceInputError";
        this.issues = issues;
    }
}

/** The outcome of {@link tryComputeInvoice}: totals, or the issues that prevent them. */
export type InvoiceComputeResult = { ok: true; computation: InvoiceComputation } | { ok: false; issues: InvoiceIssue[] };

/**
 * Computes every line and document amount (design §3.2). Exact integer math on `bigint`; every
 * amount is a multiple of {@link INVOICE_STEP}. A document with no lines (a draft) applies no
 * document discount, so a fixed one kept from deleted rows never reads as exceeding. Throws {@link InvoiceInputError} when the input is
 * out of range or a discount exceeds what it discounts. The API calls this on every write; the
 * admin editor calls {@link tryComputeInvoice} for its live totals.
 */
export function computeInvoice(input: InvoiceInput): InvoiceComputation {
    const result = tryComputeInvoice(input);
    if (!result.ok) throw new InvoiceInputError(result.issues);
    return result.computation;
}

/** {@link computeInvoice} without throwing: half-typed editor state answers its issues instead. */
export function tryComputeInvoice(input: InvoiceInput): InvoiceComputeResult {
    const issues = inputIssues(input);
    if (issues.length > 0) return { ok: false, issues };
    return computeChecked(input);
}

interface ExactLine {
    base: bigint;
    lineDiscount: bigint;
    net: bigint;
    share: bigint;
    taxable: bigint;
    tax: bigint;
    total: bigint;
}

function computeChecked(input: InvoiceInput): InvoiceComputeResult {
    const issues: InvoiceIssue[] = [];
    const lines: ExactLine[] = input.lines.map((line, index) => {
        const base = roundToStep(BigInt(line.unitPrice) * BigInt(line.quantityMilli), QTY);
        if (base > MONEY_MAX) {
            issues.push({
                code: "E_SALES_INVOICE_TOTAL_TOO_LARGE",
                field: "unitPrice",
                line: index,
                max: INVOICE_LIMITS.money.max,
            });
        }
        const lineDiscount = discountAmount(line.discount, base);
        if (lineDiscount === null) {
            issues.push({ code: "E_SALES_INVOICE_DISCOUNT_EXCEEDS", field: "discount", line: index });
        }
        const discount = lineDiscount ?? 0n;
        return { base, lineDiscount: discount, net: base - discount, share: 0n, taxable: 0n, tax: 0n, total: 0n };
    });
    const subtotal = sum(lines.map((line) => line.net));
    if (subtotal > MONEY_MAX) {
        issues.push({ code: "E_SALES_INVOICE_TOTAL_TOO_LARGE", field: "grandTotal", max: INVOICE_LIMITS.money.max });
    }
    const documentDiscount = input.lines.length === 0 ? 0n : discountAmount(input.discount, subtotal);
    if (documentDiscount === null) {
        issues.push({ code: "E_SALES_INVOICE_DISCOUNT_EXCEEDS", field: "discount" });
    }
    if (issues.length > 0) return { ok: false, issues };

    const discount = documentDiscount ?? 0n;
    const shares = allocate(
        discount,
        lines.map((line) => line.net),
    );
    lines.forEach((line, index) => {
        const rate = input.taxEnabled ? BigInt(input.lines[index]!.taxRateBp) : 0n;
        line.share = shares[index]!;
        line.taxable = line.net - line.share;
        if (input.pricesIncludeTax) {
            line.tax = line.taxable - roundToStep(line.taxable * BP, BP + rate);
            line.total = line.taxable;
        } else {
            line.tax = roundToStep(line.taxable * rate, BP);
            line.total = line.taxable + line.tax;
        }
    });

    const shipping = BigInt(input.shippingAmount);
    const grandTotal = sum(lines.map((line) => line.total)) + shipping;
    if (grandTotal > MONEY_MAX) {
        return {
            ok: false,
            issues: [{ code: "E_SALES_INVOICE_TOTAL_TOO_LARGE", field: "grandTotal", max: INVOICE_LIMITS.money.max }],
        };
    }

    const computation: InvoiceComputation = {
        lines: lines.map(toLineComputation),
        subtotal: Number(subtotal),
        lineDiscountTotal: Number(sum(lines.map((line) => line.lineDiscount))),
        discountTotal: Number(discount),
        taxTotal: Number(sum(lines.map((line) => line.tax))),
        shippingTotal: Number(shipping),
        grandTotal: Number(grandTotal),
    };
    assertInvariants(computation, input.pricesIncludeTax);
    return { ok: true, computation };
}

/**
 * A catalog price as the unit price a document can take: the nearest whole Toman, halves up. That is
 * how every surface shows an off-grid price, so a row starts at the number the shop sees on its site.
 * Only for a default the member did not type; typed money off the grid stays an issue.
 */
export function wholeTomanPrice(rial: number): number {
    return Math.round(rial / INVOICE_STEP) * INVOICE_STEP;
}

/**
 * Rounds the non-negative rational `numerator / denominator` to the nearest multiple of
 * {@link INVOICE_STEP}, half to even (banker's rounding, like the API's `rounding.ts`).
 */
export function roundToStep(numerator: bigint, denominator: bigint): bigint {
    const scaled = denominator * STEP;
    const quotient = numerator / scaled;
    const twiceRemainder = (numerator % scaled) * 2n;
    let units = quotient;
    if (twiceRemainder > scaled || (twiceRemainder === scaled && quotient % 2n === 1n)) units += 1n;
    return units * STEP;
}

/** The discount in Rial, or `null` when a fixed discount is larger than `base`. */
function discountAmount(discount: InvoiceDiscount, base: bigint): bigint | null {
    if (discount.kind === "percent") return roundToStep(base * BigInt(discount.value), BP);
    if (discount.kind === "fixed") {
        const value = BigInt(discount.value);
        return value > base ? null : value;
    }
    return 0n;
}

/**
 * Splits the document discount over the lines pro rata by `net`, in units of {@link INVOICE_STEP},
 * by largest remainder: each line gets the floor of its quota, then the leftover units go one each
 * to the largest fractional parts, ties to the larger weight, then the lower position. The shares
 * add up to `discount` exactly and no share exceeds its line's `net`.
 */
export function allocate(discount: bigint, nets: readonly bigint[]): bigint[] {
    const units = discount / STEP;
    const weights = nets.map((net) => net / STEP);
    const totalWeight = sum(weights);
    if (units === 0n || totalWeight === 0n) return nets.map(() => 0n);
    const floors = weights.map((weight) => (units * weight) / totalWeight);
    let leftover = units - sum(floors);
    const order = weights
        .map((weight, index) => ({ index, weight, remainder: (units * weight) % totalWeight }))
        .filter((entry) => entry.weight > 0n)
        .sort((a, b) => compareDesc(a.remainder, b.remainder) || compareDesc(a.weight, b.weight) || a.index - b.index);
    for (const entry of order) {
        if (leftover === 0n) break;
        floors[entry.index] = floors[entry.index]! + 1n;
        leftover -= 1n;
    }
    return floors.map((share) => share * STEP);
}

function compareDesc(a: bigint, b: bigint): number {
    if (a === b) return 0;
    return a > b ? -1 : 1;
}

function sum(values: readonly bigint[]): bigint {
    let total = 0n;
    for (const value of values) total += value;
    return total;
}

function toLineComputation(line: ExactLine): InvoiceLineComputation {
    return {
        base: Number(line.base),
        lineDiscount: Number(line.lineDiscount),
        net: Number(line.net),
        invoiceDiscountShare: Number(line.share),
        taxable: Number(line.taxable),
        tax: Number(line.tax),
        total: Number(line.total),
    };
}

/**
 * The §3.2 invariants. A failure is a bug in this module, never bad input, so it throws a plain
 * `Error` instead of an issue.
 */
function assertInvariants(result: InvoiceComputation, inclusive: boolean): void {
    const amounts = [
        result.subtotal,
        result.lineDiscountTotal,
        result.discountTotal,
        result.taxTotal,
        result.shippingTotal,
        result.grandTotal,
    ];
    let shareTotal = 0;
    let lineTotal = 0;
    for (const line of result.lines) {
        amounts.push(line.base, line.lineDiscount, line.net, line.invoiceDiscountShare, line.taxable, line.tax, line.total);
        shareTotal += line.invoiceDiscountShare;
        lineTotal += line.total;
        if (line.taxable + (inclusive ? 0 : line.tax) !== line.total) fail("line total");
        if (line.invoiceDiscountShare > line.net) fail("share above net");
    }
    for (const amount of amounts) {
        if (!Number.isSafeInteger(amount) || amount < 0 || amount % INVOICE_STEP !== 0) fail("amount off the grid");
    }
    if (shareTotal !== result.discountTotal) fail("shares do not add up to the discount");
    if (lineTotal + result.shippingTotal !== result.grandTotal) fail("grand total");
    const expected = result.subtotal - result.discountTotal + (inclusive ? 0 : result.taxTotal) + result.shippingTotal;
    if (expected !== result.grandTotal) fail("grand total reconciliation");
}

function fail(what: string): never {
    throw new Error(`@raayti/invoicing invariant broken: ${what}`);
}
