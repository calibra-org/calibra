import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchPdf, PdfFileError } from "#/components/pdf-export/fetch-pdf";
import { toForm as settingsForm, changedCount, toUpdate } from "#/views/settings/invoices/schema";

import { historyRows, payFailureKey, updateSummary } from "./detail/history";
import { crashBufferKey, readCrashBuffer } from "./editor/crash-buffer";
import { emptyInvoiceForm } from "./editor/sales-invoice-form";
import { SETTINGS, storedInvoice, storedLine } from "./fixtures.test-support";
import { AMOUNT_RANGE_KEYS, amountRangeFrom, withAmountRange } from "./list/amount-facet";
import { isSmsSettled } from "./send/share";
import { remaining } from "./shared/invoice-display";
import { compareVersions, isSameVersion } from "./version/compare";

afterEach(() => vi.unstubAllGlobals());

describe("compareVersions", () => {
    it("recognises rows by what they sell, since ids change on every save", () => {
        const before = storedInvoice();
        const [headphones, cable] = before.lines;
        const after = storedInvoice({
            lines: [
                { ...headphones!, id: 50, quantity_milli: 3000 },
                { ...cable!, id: 51 },
                storedLine({ id: 52, kind: "custom", product_id: null, name: "بیمه" }),
            ],
            notes_customer: "تحویل عصر",
            totals: { ...before.totals, grand_total: 7_000_000 },
        });
        const diff = compareVersions(before, after);
        expect(diff.fields).toEqual(["notes"]);
        expect(diff.changed.map((row) => row.name)).toEqual(["هدفون"]);
        expect(diff.added.map((row) => row.name)).toEqual(["بیمه"]);
        expect(diff.removed.map((row) => row.name)).toEqual(["نصب"]);
        expect(diff.grandTotal).toEqual([5_491_670, 7_000_000]);
    });

    it("ignores the key order a stored snapshot comes back in", () => {
        const current = storedInvoice();
        const reversed = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).reverse()) as T;
        const stored = storedInvoice({
            buyer: reversed(current.buyer),
            shipping: reversed(current.shipping),
            lines: current.lines.map((line) => ({ ...line, discount: reversed(line.discount) })),
        });
        expect(isSameVersion(compareVersions(stored, current))).toBe(true);
    });

    it("says when nothing changed", () => {
        expect(isSameVersion(compareVersions(storedInvoice(), storedInvoice()))).toBe(true);
    });
});

describe("the history", () => {
    const at = "2026-12-20T10:00:00.000Z";
    it("adds the derived expiry to an expired document only", () => {
        expect(historyRows([], { state: "expired", expires_at: at })).toEqual([{ kind: "expired", at }]);
        expect(historyRows([], { state: "paid", expires_at: at })).toEqual([]);
    });

    it("words an edit once per part", () => {
        const payload = { changes: { fields: ["buyer", "customer_id", "lines", "secret"], grand_total: [1, 2] } };
        expect(updateSummary(payload as never)).toEqual({ fields: ["buyer", "lines"], grandTotal: [1, 2] });
        expect(updateSummary({} as never)).toEqual({ fields: [], grandTotal: null });
    });

    it("maps a failure reason, known or not", () => {
        expect(payFailureKey("psp_cancelled")).toBe("cancelled");
        expect(payFailureKey("something_new")).toBe("unknown");
    });
});

describe("the crash buffer", () => {
    const now = Date.UTC(2026, 11, 22);
    const entry = { v: 2, clientRef: "ref", revision: null, parts: ["notes"], at: now - 1000, form: emptyInvoiceForm(SETTINGS) };

    it("restores a recent entry of the same revision", () => {
        expect(readCrashBuffer(entry, null, now)).toBe(entry);
    });

    it.each([
        ["another revision", { ...entry, revision: "v2" }],
        ["an old entry", { ...entry, at: now - 8 * 24 * 60 * 60_000 }],
        ["a broken form", { ...entry, form: {} }],
        ["another format", { ...entry, v: 1 }],
        ["an unknown part", { ...entry, parts: ["secret"] }],
        ["nothing", undefined],
    ])("ignores %s", (_label, value) => {
        expect(readCrashBuffer(value, null, now)).toBeNull();
    });

    it("has one slot per shop and document, and per customer a new one is opened for", () => {
        const keys = [crashBufferKey("a", null), crashBufferKey("b", null), crashBufferKey("a", 4), crashBufferKey("a", null, 4)];
        expect(new Set(keys).size).toBe(4);
    });
});

describe("the list", () => {
    it.each(AMOUNT_RANGE_KEYS)("reads the %s range back from the filters", (range) => {
        const other = { field: "kind", op: "eq", value: "invoice" } as const;
        const filters = withAmountRange([other], range);
        expect(filters[0]).toEqual(other);
        expect(amountRangeFrom(filters)).toBe(range);
        expect(withAmountRange(filters, null)).toEqual([other]);
    });

    it("counts down to the deadline and past it", () => {
        const now = Date.UTC(2026, 11, 22);
        expect(remaining(new Date(now + 31 * 3_600_000).toISOString(), now)).toMatchObject({ unit: "hours", count: 31 });
        expect(remaining(new Date(now - 2 * 3_600_000).toISOString(), now)).toEqual({ past: true, unit: "hours", count: 2 });
        expect(remaining(null, now)).toBeNull();
    });
});

describe("the SMS state", () => {
    it.each([
        ["queued", false],
        ["sent", false],
        ["delivered", true],
        ["failed", true],
        ["suppressed", true],
    ])("%s settled: %s", (status, settled) => {
        expect(isSmsSettled({ status } as never)).toBe(settled);
    });
});

describe("the PDF", () => {
    it("carries the API's own reason when it is refused", async () => {
        vi.stubGlobal(
            "fetch",
            async () => new Response(JSON.stringify({ errors: [{ message: "در دسترس نیست" }] }), { status: 503 }),
        );
        const failure = await fetchPdf("/api/admin/aurora/sales-invoices/4/pdf").catch((error: unknown) => error);
        expect(failure).toBeInstanceOf(PdfFileError);
        expect((failure as Error).message).toBe("در دسترس نیست");
    });
});

describe("the shop's invoice settings", () => {
    it("round-trip, count changes and clear blank fields", () => {
        const saved = settingsForm(SETTINGS);
        expect(changedCount(saved, saved)).toBe(0);
        const form = { ...saved, tax_rate_bp: 900, seller: { ...saved.seller, name: " ولتا " }, stamp: { id: 8, url: "s.webp" } };
        expect(changedCount(form, saved)).toBe(3);
        expect(toUpdate(form)).toMatchObject({ tax_rate_bp: 900, seller: { name: "ولتا", phone: null, stamp_media_id: 8 } });
    });
});
