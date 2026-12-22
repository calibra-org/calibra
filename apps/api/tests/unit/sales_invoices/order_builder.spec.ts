import { test } from "@japa/runner";
import { computeInvoice, INVOICE_STEP } from "@raayti/invoicing";

import AdminOrderEditController from "#controllers/admin/order_edit_controller";
import type Order from "#models/order";
import { type DocumentContent, invoiceInput, type LineContent } from "#services/sales_invoices/document_view";
import {
    DOCUMENT_DISCOUNT_LABEL,
    mappedGrandTotal,
    type OrderMapping,
    orderMapping,
} from "#services/sales_invoices/order_builder";

/**
 * The order a document becomes (`docs/invoices.md` §4.3) must add up to the document in the order
 * code that already exists, so 500 random documents are put through the edit controller's own sum.
 */

/** mulberry32, seeded so a failure can be replayed. */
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

function lineOf(extra: Partial<LineContent> = {}): LineContent {
    return {
        kind: "custom",
        productId: null,
        variationId: null,
        variationIdSnapshot: null,
        name: "خدمات",
        sku: null,
        unit: null,
        quantityMilli: 1000,
        unitPrice: 1_000_000,
        discountKind: "none",
        discountValue: 0,
        taxRateBp: 0,
        note: null,
        catalogPrice: null,
        attributesSnapshot: {},
        ...extra,
    };
}

function documentOf(extra: Partial<DocumentContent> = {}): DocumentContent {
    return {
        kind: "proforma",
        buyer: {},
        address: null,
        discountKind: "none",
        discountValue: 0,
        shippingMode: "none",
        shippingMethodCode: null,
        shippingTitle: null,
        shippingAmount: 0,
        taxEnabled: true,
        pricesIncludeTax: false,
        notesCustomer: null,
        lines: [lineOf()],
        ...extra,
    };
}

function randomContent(random: () => number, pricesIncludeTax: boolean): DocumentContent {
    const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
    const lines = Array.from({ length: int(1, 12) }, () => {
        const product = random() < 0.5;
        const discounted = random() < 0.4;
        return lineOf({
            kind: product ? "product" : "custom",
            productId: product ? int(1, 999) : null,
            quantityMilli: product || random() < 0.5 ? int(1, 20) * 1000 : int(1, 20_000),
            unitPrice: int(1, 5_000_000) * INVOICE_STEP,
            discountKind: discounted ? "percent" : "none",
            discountValue: discounted ? int(0, 10_000) : 0,
            taxRateBp: [0, 900, 1000, int(0, 10_000)][int(0, 3)]!,
        });
    });
    const shipped = random() < 0.5;
    const discounted = random() < 0.5;
    return documentOf({
        lines,
        pricesIncludeTax,
        taxEnabled: random() < 0.85,
        discountKind: discounted ? "percent" : "none",
        discountValue: discounted ? int(0, 10_000) : 0,
        shippingMode: shipped ? "amount" : "none",
        shippingAmount: shipped ? int(0, 500_000) * INVOICE_STEP : 0,
    });
}

/** The totals the order editor computes from the rows. */
function editorTotals(mapping: OrderMapping) {
    const order = {
        lineItems: mapping.lines.map((line) => ({ total: line.total, totalTax: 0 })),
        shippingLines: mapping.shipping ? [{ total: mapping.shipping.total, totalTax: 0 }] : [],
        feeLines: [],
        couponLines: mapping.discount > 0 ? [{ discount: mapping.discount, discountTax: 0 }] : [],
    } as unknown as Order;
    const controller = new AdminOrderEditController() as unknown as {
        calculateTotals(order: Order): { itemsTotal: number; grandTotal: number };
    };
    return controller.calculateTotals(order);
}

test.group("Sales invoice order mapping", () => {
    for (const inclusive of [false, true]) {
        test(`500 random documents reconcile with the order editor (${inclusive ? "inclusive" : "exclusive"})`, ({ assert }) => {
            const random = prng(inclusive ? 11 : 7);
            for (let run = 0; run < 500; run += 1) {
                const content = randomContent(random, inclusive);
                const computation = computeInvoice(invoiceInput(content));
                const mapping = orderMapping(content, computation);
                const totals = editorTotals(mapping);
                assert.equal(mappedGrandTotal(mapping), computation.grandTotal, `run ${run}`);
                assert.equal(totals.grandTotal, computation.grandTotal, `run ${run}`);
                assert.equal(totals.itemsTotal, mapping.itemsTotal, `run ${run}`);
                assert.equal(
                    mapping.taxLines.reduce((sum, line) => sum + line.total, 0),
                    computation.taxTotal,
                    `run ${run}: tax per rate`,
                );
                for (const line of mapping.lines) assert.isTrue(Number.isInteger(line.quantity) && line.quantity >= 1);
            }
        });
    }

    test("an exclusive row carries its VAT in the unit price and the total", ({ assert }) => {
        const content = documentOf({ lines: [lineOf({ quantityMilli: 3000, taxRateBp: 1000 })] });
        const [line] = orderMapping(content, computeInvoice(invoiceInput(content))).lines;
        assert.containsSubset(line, {
            quantity: 3,
            priceSnapshot: 1_100_000,
            subtotal: 3_300_000,
            total: 3_300_000,
            tax: 300_000,
        });
        assert.containsSubset(line!.attributesSnapshot, { source: "sales_invoice", unit_price: 1_000_000, tax_rate_bp: 1000 });
    });

    test("a fractional row becomes one piece that names its amount", ({ assert }) => {
        const content = documentOf({ taxEnabled: false, lines: [lineOf({ name: "پارچه", unit: "متر", quantityMilli: 2500 })] });
        const [line] = orderMapping(content, computeInvoice(invoiceInput(content))).lines;
        assert.equal(line!.quantity, 1);
        assert.equal(line!.total, 2_500_000);
        assert.match(line!.nameSnapshot, /^پارچه \(۲.۵ متر\)$/);
    });

    test("a long name keeps its amount inside the column", ({ assert }) => {
        const content = documentOf({ lines: [lineOf({ name: "ن".repeat(255), unit: "متر", quantityMilli: 1500 })] });
        const [line] = orderMapping(content, computeInvoice(invoiceInput(content))).lines;
        assert.lengthOf([...line!.nameSnapshot], 255);
        assert.isTrue(line!.nameSnapshot.endsWith("متر)"));
    });

    test("the document discount and shipping are lines of their own", ({ assert }) => {
        const content = documentOf({
            taxEnabled: false,
            discountKind: "fixed",
            discountValue: 200_000,
            shippingMode: "amount",
            shippingTitle: "پیک",
            shippingAmount: 500_000,
        });
        const mapping = orderMapping(content, computeInvoice(invoiceInput(content)));
        assert.equal(mapping.discount, 200_000);
        assert.deepEqual(mapping.shipping, { methodCode: "sales_invoice", title: "پیک", total: 500_000 });
        assert.equal(mapping.grandTotal, 1_300_000);
        assert.equal(DOCUMENT_DISCOUNT_LABEL, "تخفیف فاکتور");
    });
});
