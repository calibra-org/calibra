import { describe, expect, it } from "vitest";

import type { ProductPick } from "#/lib/products/product-picker";

import { SETTINGS, storedInvoice, storedLine } from "../fixtures.test-support";

import { normalizePhoneInput } from "./customer-card";
import {
    addressFromCustomer,
    adoptCustomer,
    buyerErrors,
    changedParts,
    customLine,
    emptyInvoiceForm,
    formFromInvoice,
    formTotals,
    type InvoiceFormState,
    isDirty,
    isNationalCode,
    lineFromPick,
    type ProvinceOption,
    provinceOf,
    reapplyParts,
    saveBlocker,
    sendBlocker,
    toCustomLine,
    warningsByLine,
    writeBody,
} from "./sales-invoice-form";
import { zoneForProvince, zoneRate } from "./shipping-card";

const ready = (overrides: Partial<InvoiceFormState> = {}): InvoiceFormState => ({
    ...formFromInvoice(storedInvoice()),
    ...overrides,
});

describe("the live totals", () => {
    it("equal the API's stored total for the design's worked example", () => {
        const { computation, issues } = formTotals(ready());
        expect(issues).toEqual([]);
        expect(computation?.grandTotal).toBe(storedInvoice().totals.grand_total);
        expect(computation?.taxTotal).toBe(391_670);
    });

    it("leave the shipping amount out when nothing is shipped", () => {
        const form = ready();
        const none = formTotals({ ...form, shipping: { ...form.shipping, mode: "none" } });
        expect(none.computation?.grandTotal).toBe(5_091_670);
    });
});

describe("the write body", () => {
    it("starts from the shop's own defaults", () => {
        const body = writeBody(emptyInvoiceForm({ ...SETTINGS, validity_hours: 72, tax_enabled: false }));
        expect(body).toMatchObject({ kind: "proforma", validity_hours: 72, tax_enabled: false, lines: [] });
        expect(body).not.toHaveProperty("address");
        expect(body).not.toHaveProperty("customer_id");
        expect(body.buyer?.phone).toBeNull();
    });

    it("round-trips a stored document without a change", () => {
        const form = ready();
        expect(isDirty(form, ready())).toBe(false);
        expect(writeBody(form).lines?.[0]).toMatchObject({ id: 1, product_id: 42, quantity_milli: 2000, unit_price: 1_500_000 });
    });

    it("normalises Persian digits in the buyer's codes and phone", () => {
        const form = ready();
        const body = writeBody({
            ...form,
            buyer: { ...form.buyer, kind: "company", phone: "۰۹۱۲۵۵۵۴۴۳۳", company_national_id: "۱۰۱۰۱۲۳۴۵۶۷" },
        });
        expect(body.buyer).toMatchObject({ phone: "09125554433", company_national_id: "10101234567", national_code: null });
    });

    it("sends an address only when the member entered one, and leaves a stored one alone", () => {
        const form = ready();
        const typed = { ...form.address, address_line_1: "خیابان بهار", plaque: "۱۲" };
        const entered = writeBody({ ...form, addressMode: "entered", address: typed });
        expect(entered.address).toMatchObject({ recipient_name: "سارا محمدی", address_line_1: "خیابان بهار" });
        const stored = { ...form, hasStoredAddress: true };
        expect(writeBody({ ...stored, addressMode: "entered", address: typed })).not.toHaveProperty("address");
        expect(writeBody({ ...stored, addressMode: "entered", address: typed, addressEdited: true })).toHaveProperty("address");
        expect(writeBody({ ...stored, addressMode: "customer" }).address).toBeNull();
        expect(writeBody({ ...form, address: typed })).not.toHaveProperty("address");
    });
});

describe("rows", () => {
    const pick = {
        product: { id: 5, name: "گوشی", sku: "P-5", price: 900, thumbnailUrl: "p.webp", stock: "in_stock" },
        variation: { id: 51, label: "مشکی", sku: "P-5-B", price: 1000, thumbnailUrl: null, stock: "out_of_stock" },
    } as unknown as ProductPick;

    it("take the picked version's price, code and stock", () => {
        expect(lineFromPick(pick, "k", 1000)).toMatchObject({
            productId: 5,
            variationId: 51,
            unitPrice: 1000,
            catalogPrice: 1000,
            sku: "P-5-B",
            imageUrl: "p.webp",
            stock: "out_of_stock",
            taxRateBp: 1000,
        });
    });

    it("start at the nearest whole Toman and remember the site's own price", () => {
        const offGrid = { ...pick, variation: { ...pick.variation, price: 1_234_567 } } as ProductPick;
        const line = lineFromPick(offGrid, "k", 1000);
        expect(line).toMatchObject({ unitPrice: 1_234_570, catalogPrice: 1_234_567 });
        expect(saveBlocker(ready({ lines: [line] }))).toBeNull();
    });

    it("keep their words and price when they leave the catalog", () => {
        expect(toCustomLine(lineFromPick(pick, "k", 1000))).toMatchObject({
            kind: "custom",
            productId: null,
            name: "گوشی (مشکی)",
            unitPrice: 1000,
            catalogPrice: null,
        });
    });
});

describe("the province of an address", () => {
    const provinces = [
        { id: 8, code: "IR-23", name: { fa: "تهران", en: "Tehran" } },
        { id: 4, code: "IR-10", name: { fa: "اصفهان", en: "Isfahan" } },
    ] as ProvinceOption[];

    it("shows by name when only its region is stored, and is kept by a save", () => {
        const address = {
            recipient_name: "سارا محمدی",
            recipient_phone: null,
            country: "IR",
            region_id: 8,
            region_text: null,
            region: "تهران",
            city: null,
            address_line_1: "خیابان بهار",
            address_line_2: null,
            postcode: null,
            plaque: null,
            unit: null,
            source: "customer",
        } as const;
        const form = formFromInvoice(storedInvoice({ address }));
        expect(form.address).toMatchObject({ region_id: 8, province: "تهران" });
        expect(writeBody({ ...form, addressEdited: true }).address).toMatchObject({ region_id: 8, region_text: "تهران" });
    });

    it("is found by region first, then by name", () => {
        expect(provinceOf(provinces, { region_id: 4, province: "تهران" })?.code).toBe("IR-10");
        expect(provinceOf(provinces, { region_id: null, province: "تهران" })?.code).toBe("IR-23");
        expect(provinceOf(provinces, { region_id: null, province: "" })).toBeUndefined();
    });

    it("comes with a saved address that names it by region only", () => {
        const saved = {
            firstName: "سارا",
            lastName: "محمدی",
            phone: "09125554433",
            addressLine1: "خیابان بهار",
            addressLine2: null,
            city: "اصفهان",
            postcode: "",
            country: "IR",
            provinceCode: "4",
            regionText: null,
            plaque: null,
            unit: null,
        } as unknown as Parameters<typeof addressFromCustomer>[0];
        expect(addressFromCustomer(saved, provinces)).toMatchObject({ region_id: 4, province: "اصفهان" });
        const typed = { ...saved, provinceCode: "", regionText: "کابل" };
        expect(addressFromCustomer(typed, provinces)).toMatchObject({ region_id: null, province: "کابل" });
    });
});

describe("what blocks a document", () => {
    const form = ready();
    const cases: [string, Partial<InvoiceFormState>, string][] = [
        ["no phone", { buyer: { ...form.buyer, phone: " " } }, "phone"],
        ["a wrong phone", { buyer: { ...form.buyer, phone: "0912" } }, "buyer"],
        ["no rows", { lines: [] }, "noLines"],
        ["an unnamed row", { lines: [customLine("a", 0)] }, "lineName"],
        ["an unfinished address", { addressMode: "entered" }, "address"],
        ["a discount above the price", { discount: { kind: "fixed", value: 99_000_000 } }, "amounts"],
        [
            "nothing to pay",
            {
                lines: [{ ...customLine("a", 0), name: "هدیه" }],
                discount: { kind: "none", value: 0 },
                shipping: { ...form.shipping, amount: 0 },
            },
            "zeroTotal",
        ],
    ];
    it.each(cases)("%s", (_label, patch, key) => {
        expect(sendBlocker({ ...form, ...patch })?.key).toBe(key);
    });

    it("nothing, once it is complete", () => {
        expect(sendBlocker(form)).toBeNull();
        expect(sendBlocker(form, { paying: true })).toEqual({ key: "paying" });
    });

    it("a product the shop no longer sells, by name", () => {
        const invoice = storedInvoice({ warnings: [{ line: 0, code: "product_deleted" }] as never });
        expect(sendBlocker(formFromInvoice(invoice), { warnings: warningsByLine(invoice) })).toEqual({
            key: "unavailable",
            name: "هدفون",
        });
    });

    it("a draft saves with no phone and no rows", () => {
        expect(saveBlocker(emptyInvoiceForm(SETTINGS))).toBeNull();
    });
});

describe("the buyer", () => {
    it("checks the national code's checksum", () => {
        expect(isNationalCode("۰۰۸۴۵۷۵۹۴۸")).toBe(true);
        expect(isNationalCode("0084575949")).toBe(false);
        expect(isNationalCode("1111111111")).toBe(false);
        expect(buyerErrors({ ...ready().buyer, national_code: "123" })).toEqual(["national_code"]);
    });

    it.each([
        ["۰۹۱۲ ۵۵۵ ۴۴۳۳", "09125554433"],
        ["+989125554433", "09125554433"],
        ["0912-55", "091255"],
    ])("keeps %s as %s", (typed, kept) => {
        expect(normalizePhoneInput(typed)).toBe(kept);
    });

    it("keeps a typed name when a customer is found by phone", () => {
        const customer = { id: 3, firstName: "مریم", lastName: "احمدی", phone: "09121112233" } as never;
        const typed = ready();
        expect(adoptCustomer(typed, customer).buyer).toMatchObject({ first_name: "سارا", phone: "09125554433" });
        const blank = adoptCustomer(emptyInvoiceForm(SETTINGS), customer);
        expect(blank).toMatchObject({ customerId: 3, customerTouched: true });
        expect(blank.buyer).toMatchObject({ first_name: "مریم", phone: "09121112233" });
    });
});

describe("a version conflict", () => {
    it("puts only this member's changes back over the newer version", () => {
        const base = ready();
        const mine = { ...base, notesCustomer: "تحویل عصر" };
        const latest = { ...base, validityHours: 72 };
        const parts = changedParts(mine, base);
        expect(parts).toEqual(["notes"]);
        expect(reapplyParts(latest, mine, parts)).toMatchObject({ validityHours: 72, notesCustomer: "تحویل عصر" });
    });

    it("adds back a row whose stored id is gone as a new one", () => {
        const base = ready();
        const latest = formFromInvoice(storedInvoice({ lines: [storedLine({ id: 90 })] }));
        expect(reapplyParts(latest, base, ["lines"]).lines.map((line) => line.id)).toEqual([null, null, null]);
    });
});

describe("the shipping rate", () => {
    const zone = (id: number, codes: string[], fallback = false) =>
        ({ id, is_fallback: fallback, locations: codes.map((code) => ({ type: "state", code })) }) as never;
    const zones = [zone(1, ["IR-23"]), zone(2, [], true)];

    it("comes from the province's own zone, else the shop's fallback", () => {
        expect(zoneForProvince(zones, "IR-23")?.id).toBe(1);
        expect(zoneForProvince(zones, "IR-10")?.id).toBe(2);
        expect(zoneForProvince(zones, null)).toBeNull();
    });

    it("is null for a method with no flat cost, off, or unknown", () => {
        const row = (enabled: boolean, cost: number | null) => [{ method_code: "post", enabled, settings: { cost } }] as never;
        expect(zoneRate(row(true, 500), "post")).toBe(500);
        expect(zoneRate(row(true, 450_004), "post")).toBe(450_000);
        expect(zoneRate(row(true, null), "post")).toBeNull();
        expect(zoneRate(row(false, 500), "post")).toBeNull();
        expect(zoneRate(undefined, "post")).toBeNull();
    });
});
