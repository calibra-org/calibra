import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    type PublicSalesInvoice,
    isOutdatedRefusal,
    readPayAnswer,
    type SalesInvoiceOutcome,
    salesInvoiceReturn,
    salesInvoiceViewState,
} from "#/lib/sales-invoice/view-state";

const NONE = salesInvoiceReturn({});
const GATEWAY = { id: 3, code: "zarinpal" } as PublicSalesInvoice["payment_methods"][number];

function line(id: number, issue: "unavailable" | null = null) {
    return { id, name: `Item ${id}`, issue } as PublicSalesInvoice["lines"][number];
}

function invoice(over: Partial<PublicSalesInvoice> = {}): PublicSalesInvoice {
    return {
        kind: "proforma",
        state: "open",
        version: 4,
        server_time: "2026-12-22T10:00:00.000Z",
        requires_address: false,
        address: null,
        lines: [line(1), line(2)],
        payment_methods: [GATEWAY],
        last_payment: null,
        ...over,
    } as PublicSalesInvoice;
}

describe("salesInvoiceViewState", () => {
    it("lets an open document be paid", () => {
        const view = salesInvoiceViewState(invoice(), NONE, null);
        assert.deepEqual(view, {
            phase: "payable",
            banner: null,
            blocker: null,
            unavailable: { ids: [], name: null },
            needsAddress: false,
            canPay: true,
            poll: false,
        });
    });

    it("asks for the address first, and only while there is none", () => {
        const needed = salesInvoiceViewState(invoice({ requires_address: true }), NONE, null);
        assert.equal(needed.blocker, "address");
        assert.equal(needed.canPay, false);
        assert.equal(needed.needsAddress, true);
        const given = { address_line_1: "x" } as PublicSalesInvoice["address"];
        const filled = salesInvoiceViewState(invoice({ requires_address: true, address: given }), NONE, null);
        assert.equal(filled.canPay, true);
        assert.equal(filled.needsAddress, false);
        const paid = salesInvoiceViewState(invoice({ state: "paid", requires_address: true }), NONE, null);
        assert.equal(paid.needsAddress, false);
    });

    it("blocks on a row the shop removed, naming it, before anything the customer could do", () => {
        const view = salesInvoiceViewState(
            invoice({ lines: [line(1), line(2, "unavailable")], requires_address: true, payment_methods: [] }),
            NONE,
            null,
        );
        assert.equal(view.blocker, "unavailable");
        assert.equal(view.needsAddress, true);
        assert.deepEqual(view.unavailable, { ids: [2], name: "Item 2" });
    });

    it("keeps a stock block for the version it answered, and forgets it once the shop edits", () => {
        const outcome: SalesInvoiceOutcome = { kind: "stock_blocked", version: 4, lines: [{ id: 1, name: "Item 1" }] };
        const blocked = salesInvoiceViewState(invoice(), NONE, outcome);
        assert.equal(blocked.canPay, false);
        assert.deepEqual(blocked.unavailable, { ids: [1], name: "Item 1" });
        assert.equal(salesInvoiceViewState(invoice({ version: 5 }), NONE, outcome).canPay, true);
    });

    it("says when the shop has no online gateway", () => {
        assert.equal(salesInvoiceViewState(invoice({ payment_methods: [] }), NONE, null).blocker, "noGateway");
    });

    it("keeps pay enabled after a gateway that would not open", () => {
        const view = salesInvoiceViewState(invoice(), NONE, { kind: "init_failed", reason: "gateway_timeout" });
        assert.deepEqual(view.banner, { kind: "failed", at: "start", reason: "gateway_timeout" });
        assert.equal(view.canPay, true);
    });

    it("shows a failed return with its reason, else the latest attempt's, and pay enabled", () => {
        const failed = salesInvoiceReturn({ payment: "failed", reason: "psp_cancelled" });
        const view = salesInvoiceViewState(invoice(), failed, null);
        assert.deepEqual(view.banner, { kind: "failed", at: "payment", reason: "psp_cancelled" });
        assert.equal(view.canPay, true);
        const attempt = { status: "failed", reason: "psp_not_paid" };
        assert.deepEqual(
            salesInvoiceViewState(invoice({ last_payment: attempt }), salesInvoiceReturn({ payment: "failed" }), null).banner,
            { kind: "failed", at: "payment", reason: "psp_not_paid" },
        );
    });

    it("waits and polls while a payment is checked, telling the payer from anyone else", () => {
        const paying = invoice({ state: "paying" });
        const back = salesInvoiceViewState(paying, salesInvoiceReturn({ payment: "pending", reason: "verify_pending" }), null);
        assert.deepEqual(back.banner, { kind: "pending", returned: true });
        const elsewhere = salesInvoiceViewState(paying, NONE, null);
        assert.deepEqual(elsewhere.banner, { kind: "pending", returned: false });
        for (const view of [back, elsewhere]) assert.deepEqual([view.poll, view.canPay], [true, false]);
    });

    it("answers a refused «continue» while the payment is still open", () => {
        const view = salesInvoiceViewState(invoice({ state: "paying" }), NONE, { kind: "refused", message: "متن" });
        assert.deepEqual([view.phase, view.banner, view.poll], ["paying", { kind: "refused", message: "متن" }, true]);
    });

    it("turns a pending return into the failure it ended with", () => {
        const view = salesInvoiceViewState(
            invoice({ last_payment: { status: "failed", reason: "verify_failed" } }),
            salesInvoiceReturn({ payment: "pending" }),
            null,
        );
        assert.deepEqual(view.banner, { kind: "failed", at: "payment", reason: "verify_failed" });
        assert.equal(view.poll, false);
    });

    it("holds a refused second payment as pending only until the document is read again", () => {
        const outcome: SalesInvoiceOutcome = { kind: "pending", asOf: invoice().server_time };
        assert.equal(salesInvoiceViewState(invoice(), NONE, outcome).phase, "paying");
        assert.equal(salesInvoiceViewState(invoice({ server_time: "2026-12-22T10:00:10.000Z" }), NONE, outcome).phase, "payable");
    });

    it("never lets an old banner outlive a settled document", () => {
        const failed = salesInvoiceReturn({ payment: "failed", reason: "psp_failed" });
        for (const state of ["paid", "cancelled", "expired"] as const) {
            const view = salesInvoiceViewState(invoice({ state }), failed, { kind: "changed" });
            assert.deepEqual([view.phase, view.banner, view.canPay, view.poll], [state, null, false, false]);
        }
    });
});

describe("salesInvoiceReturn", () => {
    it("ignores anything it does not know", () => {
        assert.deepEqual(salesInvoiceReturn({ payment: "won", reason: "<b>x</b>", pdf: "1" }), NONE);
        assert.deepEqual(salesInvoiceReturn({ payment: ["failed"], reason: ["x"] }), NONE);
        assert.equal(salesInvoiceReturn({ pdf: "failed" }).pdfFailed, true);
    });
});

describe("isOutdatedRefusal", () => {
    it("is every refusal about the document, and nothing about the form or the network", () => {
        for (const code of ["E_SALES_INVOICE_ADDRESS_LOCKED", "E_SALES_INVOICE_NOT_PAYABLE", "E_SALES_INVOICE_NOT_FOUND"]) {
            assert.equal(isOutdatedRefusal(code), true, code);
        }
        for (const code of ["E_VALIDATION_ERROR", "E_NETWORK", null]) assert.equal(isOutdatedRefusal(code), false, String(code));
    });
});

describe("readPayAnswer", () => {
    const shown = { version: 4, server_time: "2026-12-22T10:00:00.000Z" };
    const refuse = (code: string | null) => readPayAnswer({ ok: false, code, error: "متن" }, shown);

    it("follows a redirect", () => {
        const answer = readPayAnswer({ ok: true, data: { outcome: "redirect", redirect_url: "https://psp.example/1" } }, shown);
        assert.deepEqual(answer, { redirectTo: "https://psp.example/1" });
    });

    it("keeps the outcomes the shop recorded", () => {
        assert.deepEqual(
            readPayAnswer({ ok: true, data: { outcome: "stock_blocked", lines: [{ line_id: 7, name: "گوشی" }] } }, shown),
            { outcome: { kind: "stock_blocked", version: 4, lines: [{ id: 7, name: "گوشی" }] }, reload: false },
        );
        assert.deepEqual(readPayAnswer({ ok: true, data: { outcome: "init_failed", reason: "psp_error" } }, shown), {
            outcome: { kind: "init_failed", reason: "psp_error" },
            reload: false,
        });
    });

    it("reads the document again when the refusal says it moved on", () => {
        assert.deepEqual(refuse("E_SALES_INVOICE_CHANGED"), { outcome: { kind: "changed" }, reload: true });
        assert.deepEqual(refuse("E_SALES_INVOICE_PAYMENT_PENDING"), {
            outcome: { kind: "pending", asOf: shown.server_time },
            reload: true,
        });
        for (const code of ["E_SALES_INVOICE_EXPIRED", "E_SALES_INVOICE_PAID", "E_PAYMENT_GATEWAY_INVALID"]) {
            assert.deepEqual(refuse(code), { outcome: { kind: "refused", message: "متن" }, reload: true }, code);
        }
    });

    it("shows a transport failure and leaves the page as it is", () => {
        assert.deepEqual(refuse("E_NETWORK"), { outcome: { kind: "refused", message: "متن" }, reload: false });
        assert.deepEqual(refuse(null), { outcome: { kind: "refused", message: "متن" }, reload: false });
    });
});
