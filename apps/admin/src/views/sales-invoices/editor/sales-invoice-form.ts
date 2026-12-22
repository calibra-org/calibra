import {
    type InvoiceComputation,
    type InvoiceDiscount,
    type InvoiceInput,
    type InvoiceIssue,
    QUANTITY_SCALE,
    tryComputeInvoice,
    wholeTomanPrice,
} from "@raayti/invoicing";
import { toEnglishDigits } from "@raayti/shared/digits";
import { normalizeIranianMobile } from "@raayti/shared/phone";

import type { PickerStock, ProductPick } from "#/lib/products/product-picker";
import type { AdminGeneralSettings } from "#/lib/queries/general-settings";
import type {
    SalesInvoice,
    SalesInvoiceKind,
    SalesInvoiceSettings,
    SalesInvoiceWarning,
    SalesInvoiceWriteRequest,
} from "#/lib/queries/sales-invoices";
import type { AdminCustomer, AdminCustomerAddress } from "#/lib/types";
import { EMPTY_ADDRESS, type NewOrderAddress } from "#/views/orders/shared/address-value";

/**
 * The pure rules of the sales-invoice editor (`docs/invoices.md` §6.3), shaped like the new-order
 * page's `new-order-form.ts`: the state the page edits, how it is read from a stored document, the
 * live totals, what blocks saving or sending, and the write body. The view owns the state; the API
 * recomputes every total.
 */

export interface InvoiceFormLine {
    /** A client key: rows keep it while they are dragged and saved. */
    key: string;
    /** The stored row, so a saved product row keeps its catalog snapshot. */
    id: number | null;
    kind: "product" | "custom";
    productId: number | null;
    variationId: number | null;
    name: string;
    sku: string | null;
    /** The chosen version's label («مشکی / XL»). */
    variant: string | null;
    imageUrl: string | null;
    unit: string;
    quantityMilli: number;
    unitPrice: number;
    discount: InvoiceDiscount;
    taxRateBp: number;
    /** The site's price when the row was added; `null` for a custom row. */
    catalogPrice: number | null;
    note: string;
    /** From the picker for a new row; a stored row's stock comes with the document's warnings. */
    stock: PickerStock | null;
}

export interface InvoiceFormBuyer {
    kind: "person" | "company";
    first_name: string;
    last_name: string;
    phone: string;
    company_name: string;
    national_code: string;
    company_national_id: string;
    economic_code: string;
    registration_number: string;
    postal_code: string;
}

export interface InvoiceFormAddress extends NewOrderAddress {
    /** The province's region row; `null` for one the shop's province list does not name. */
    region_id: number | null;
    province: string;
    plaque: string;
    unit: string;
}

export interface InvoiceFormState {
    kind: SalesInvoiceKind;
    customerId: number | null;
    /** The member picked, matched or cleared the customer; otherwise the API keeps the stored link. */
    customerTouched: boolean;
    buyer: InvoiceFormBuyer;
    /** `customer`: the customer types the address on the payment page. */
    addressMode: "entered" | "customer";
    address: InvoiceFormAddress;
    /** The stored document has an address (the member's or the customer's own). */
    hasStoredAddress: boolean;
    /** The member typed or picked `address`; an untouched one is left out of a save. */
    addressEdited: boolean;
    shipping: { mode: "none" | "amount" | "method"; methodCode: string | null; title: string; amount: number };
    discount: InvoiceDiscount;
    taxEnabled: boolean;
    pricesIncludeTax: boolean;
    validityHours: number;
    reminderEnabled: boolean;
    notesCustomer: string;
    notesInternal: string;
    lines: InvoiceFormLine[];
}

export const DEFAULT_UNIT = "عدد";
export const NO_DISCOUNT: InvoiceDiscount = { kind: "none", value: 0 };
export const VALIDITY_PRESETS = [6, 24, 48, 72, 168] as const;

const EMPTY_BUYER: InvoiceFormBuyer = {
    kind: "person",
    first_name: "",
    last_name: "",
    phone: "",
    company_name: "",
    national_code: "",
    company_national_id: "",
    economic_code: "",
    registration_number: "",
    postal_code: "",
};

export const EMPTY_INVOICE_ADDRESS: InvoiceFormAddress = {
    ...EMPTY_ADDRESS,
    region_id: null,
    province: "",
    plaque: "",
    unit: "",
};

/** A new document: a proforma with the shop's own defaults. */
export function emptyInvoiceForm(settings: SalesInvoiceSettings): InvoiceFormState {
    return {
        kind: "proforma",
        customerId: null,
        customerTouched: false,
        buyer: { ...EMPTY_BUYER },
        addressMode: "customer",
        address: { ...EMPTY_INVOICE_ADDRESS },
        hasStoredAddress: false,
        addressEdited: false,
        shipping: { mode: "none", methodCode: null, title: "", amount: 0 },
        discount: { ...NO_DISCOUNT },
        taxEnabled: settings.tax_enabled,
        pricesIncludeTax: settings.prices_include_tax,
        validityHours: settings.validity_hours,
        reminderEnabled: settings.reminder_enabled,
        notesCustomer: "",
        notesInternal: "",
        lines: [],
    };
}

/** One stored name line back into the two name fields; joining them again gives the same text. */
export function splitName(name: string): { first_name: string; last_name: string } {
    const [first = "", ...rest] = name.trim().split(/\s+/);
    return { first_name: first, last_name: rest.join(" ") };
}

export function formFromInvoice(invoice: SalesInvoice): InvoiceFormState {
    const { buyer, address } = invoice;
    return {
        kind: invoice.kind,
        customerId: invoice.customer_id,
        customerTouched: false,
        buyer: {
            kind: buyer.kind,
            first_name: buyer.first_name ?? "",
            last_name: buyer.last_name ?? "",
            phone: buyer.phone === null ? "" : (normalizeIranianMobile(buyer.phone) ?? buyer.phone),
            company_name: buyer.company_name ?? "",
            national_code: buyer.national_code ?? "",
            company_national_id: buyer.company_national_id ?? "",
            economic_code: buyer.economic_code ?? "",
            registration_number: buyer.registration_number ?? "",
            postal_code: buyer.postal_code ?? "",
        },
        addressMode: address === null ? "customer" : "entered",
        address:
            address === null
                ? { ...EMPTY_INVOICE_ADDRESS }
                : {
                      ...splitName(address.recipient_name),
                      phone:
                          address.recipient_phone === null
                              ? ""
                              : (normalizeIranianMobile(address.recipient_phone) ?? address.recipient_phone),
                      address_line_1: address.address_line_1,
                      address_line_2: address.address_line_2 ?? "",
                      city: address.city ?? "",
                      postcode: address.postcode ?? "",
                      country: address.country,
                      region_id: address.region_id,
                      province: address.region ?? address.region_text ?? "",
                      plaque: address.plaque ?? "",
                      unit: address.unit ?? "",
                  },
        hasStoredAddress: address !== null,
        addressEdited: false,
        shipping: {
            mode: invoice.shipping.mode,
            methodCode: invoice.shipping.method_code,
            title: invoice.shipping.title ?? "",
            amount: invoice.shipping.amount,
        },
        discount: { ...invoice.discount },
        taxEnabled: invoice.tax_enabled,
        pricesIncludeTax: invoice.prices_include_tax,
        validityHours: invoice.validity_hours,
        reminderEnabled: invoice.reminder_enabled,
        notesCustomer: invoice.notes_customer ?? "",
        notesInternal: invoice.notes_internal ?? "",
        lines: invoice.lines.map((line) => ({
            key: `stored-${line.id}`,
            id: line.id,
            kind: line.kind,
            productId: line.product_id,
            variationId: line.variation_id ?? line.variation_id_snapshot,
            name: line.name,
            sku: line.sku,
            variant: line.variant_terms.map((term) => term.term).join(" / ") || null,
            imageUrl: null,
            unit: line.unit ?? DEFAULT_UNIT,
            quantityMilli: line.quantity_milli,
            unitPrice: line.unit_price,
            discount: { ...line.discount },
            taxRateBp: line.tax_rate_bp,
            catalogPrice: line.catalog_price,
            note: line.note ?? "",
            stock: null,
        })),
    };
}

/** A new row from the product picker, at the site's live price in whole Toman (the step a document takes). */
export function lineFromPick({ product, variation }: ProductPick, key: string, taxRateBp: number): InvoiceFormLine {
    const price = variation?.price ?? product.price ?? 0;
    return {
        key,
        id: null,
        kind: "product",
        productId: product.id,
        variationId: variation?.id ?? null,
        name: product.name,
        sku: variation?.sku ?? product.sku,
        variant: variation?.label ?? null,
        imageUrl: variation?.thumbnailUrl ?? product.thumbnailUrl,
        unit: DEFAULT_UNIT,
        quantityMilli: QUANTITY_SCALE,
        unitPrice: wholeTomanPrice(price),
        discount: { ...NO_DISCOUNT },
        taxRateBp,
        catalogPrice: price,
        note: "",
        stock: (variation ?? product).stock,
    };
}

export function customLine(key: string, taxRateBp: number): InvoiceFormLine {
    return {
        key,
        id: null,
        kind: "custom",
        productId: null,
        variationId: null,
        name: "",
        sku: null,
        variant: null,
        imageUrl: null,
        unit: DEFAULT_UNIT,
        quantityMilli: QUANTITY_SCALE,
        unitPrice: 0,
        discount: { ...NO_DISCOUNT },
        taxRateBp,
        catalogPrice: null,
        note: "",
        stock: null,
    };
}

/** «تبدیل به ردیف دلخواه»: the row keeps what the customer sees and stops touching the catalog. */
export function toCustomLine(line: InvoiceFormLine): InvoiceFormLine {
    return {
        ...line,
        id: null,
        kind: "custom",
        productId: null,
        variationId: null,
        name: line.variant === null ? line.name : `${line.name} (${line.variant})`,
        variant: null,
        catalogPrice: null,
        stock: null,
    };
}

/** The picked or matched customer fills what the member left blank; what they typed stays. */
export function adoptCustomer(state: InvoiceFormState, customer: AdminCustomer): InvoiceFormState {
    const { buyer } = state;
    const blankName = buyer.first_name.trim() === "" && buyer.last_name.trim() === "";
    const phone = buyer.phone.trim() === "" ? (normalizeIranianMobile(customer.phone) ?? "") : buyer.phone;
    return {
        ...state,
        customerId: customer.id,
        customerTouched: true,
        buyer: {
            ...buyer,
            first_name: blankName ? customer.firstName : buyer.first_name,
            last_name: blankName ? customer.lastName : buyer.last_name,
            phone,
        },
    };
}

/** The provinces of the general settings: `id` is the region an address points at. */
export type ProvinceOption = AdminGeneralSettings["options"]["provinces"][number];

/** The province an address names: by its region row, else by the name it carries. */
export function provinceOf(
    provinces: readonly ProvinceOption[],
    address: Pick<InvoiceFormAddress, "region_id" | "province">,
): ProvinceOption | undefined {
    return (
        provinces.find((province) => province.id === address.region_id) ??
        provinces.find((province) => province.name.fa === address.province)
    );
}

/** A saved address of the customer as the editor's address value; most name their province by region only. */
export function addressFromCustomer(address: AdminCustomerAddress, provinces: readonly ProvinceOption[]): InvoiceFormAddress {
    const named = {
        region_id: address.provinceCode === "" ? null : Number(address.provinceCode),
        province: address.regionText ?? "",
    };
    return {
        first_name: address.firstName,
        last_name: address.lastName,
        phone: normalizeIranianMobile(address.phone) ?? address.phone,
        address_line_1: address.addressLine1,
        address_line_2: address.addressLine2 ?? "",
        city: address.city,
        postcode: address.postcode,
        country: address.country || "IR",
        region_id: named.region_id,
        province: provinceOf(provinces, named)?.name.fa ?? named.province,
        plaque: address.plaque ?? "",
        unit: address.unit ?? "",
    };
}

/** What `@raayti/invoicing` computes from; the API builds the same input from the stored rows. */
export function invoiceInput(state: InvoiceFormState): InvoiceInput {
    return {
        lines: state.lines.map((line) => ({
            kind: line.kind,
            quantityMilli: line.quantityMilli,
            unitPrice: line.unitPrice,
            discount: line.discount,
            taxRateBp: line.taxRateBp,
            name: line.name.trim(),
            unit: line.unit.trim() || DEFAULT_UNIT,
            note: line.note.trim() || null,
        })),
        discount: state.discount,
        shippingAmount: state.shipping.mode === "none" ? 0 : state.shipping.amount,
        taxEnabled: state.taxEnabled,
        pricesIncludeTax: state.pricesIncludeTax,
    };
}

export interface FormTotals {
    /** `null` while the input has an issue (a discount above the price, an unnamed row). */
    computation: InvoiceComputation | null;
    issues: InvoiceIssue[];
}

export function formTotals(state: InvoiceFormState): FormTotals {
    const result = tryComputeInvoice(invoiceInput(state));
    return result.ok ? { computation: result.computation, issues: [] } : { computation: null, issues: [...result.issues] };
}

/** Iran's personal national ID («کد ملی») checksum, as the API's `national_id_service`. */
export function isNationalCode(value: string): boolean {
    const digits = toEnglishDigits(value).trim();
    if (!/^\d{10}$/.test(digits) || /^(\d)\1{9}$/.test(digits)) return false;
    const sum = Array.from(digits.slice(0, 9)).reduce((total, digit, index) => total + Number(digit) * (10 - index), 0);
    const rest = sum % 11;
    return Number(digits[9]) === (rest < 2 ? rest : 11 - rest);
}

export type BuyerField = "phone" | "national_code" | "company_national_id" | "postal_code" | "economic_code";

/** Buyer fields the API would refuse, so the field says so before a save. A blank field is always fine. */
export function buyerErrors(buyer: InvoiceFormBuyer): BuyerField[] {
    const digits = (value: string) => toEnglishDigits(value).trim();
    const errors: BuyerField[] = [];
    if (buyer.phone.trim() !== "" && normalizeIranianMobile(buyer.phone) === null) errors.push("phone");
    if (buyer.kind === "person" && buyer.national_code.trim() !== "" && !isNationalCode(buyer.national_code)) {
        errors.push("national_code");
    }
    if (buyer.kind === "company") {
        if (digits(buyer.company_national_id) !== "" && !/^\d{11}$/.test(digits(buyer.company_national_id))) {
            errors.push("company_national_id");
        }
        if (digits(buyer.economic_code) !== "" && !/^\d{1,14}$/.test(digits(buyer.economic_code))) errors.push("economic_code");
        if (digits(buyer.postal_code) !== "" && !/^\d{10}$/.test(digits(buyer.postal_code))) errors.push("postal_code");
    }
    return errors;
}

/** An entered address the API would refuse: it needs a recipient and a street line. */
export function addressIncomplete(state: InvoiceFormState): boolean {
    if (state.shipping.mode === "none" || state.addressMode === "customer") return false;
    return recipientName(state) === "" || state.address.address_line_1.trim() === "";
}

function recipientName({ address, buyer }: InvoiceFormState): string {
    const own = `${address.first_name.trim()} ${address.last_name.trim()}`.trim();
    return own || `${buyer.first_name.trim()} ${buyer.last_name.trim()}`.trim() || buyer.company_name.trim();
}

const UNAVAILABLE = new Set<SalesInvoiceWarning["code"]>(["product_deleted", "variation_deleted", "unpublished"]);

/** A stored row's warnings, found by the row and not the position, so they follow it while it is dragged. */
export function warningsByLine(invoice: SalesInvoice | null): Map<string, SalesInvoiceWarning[]> {
    const map = new Map<string, SalesInvoiceWarning[]>();
    if (invoice === null) return map;
    for (const warning of invoice.warnings) {
        const line = invoice.lines.find((row) => row.position === warning.line);
        if (line === undefined) continue;
        const key = `stored-${line.id}`;
        map.set(key, [...(map.get(key) ?? []), warning]);
    }
    return map;
}

/** The customer cannot buy this row at all: its product or version is gone or unpublished. */
export function isUnavailable(warnings: readonly SalesInvoiceWarning[] | undefined): boolean {
    return warnings?.some((warning) => UNAVAILABLE.has(warning.code)) ?? false;
}

/** Why a document cannot be saved or sent, as a key under `SalesInvoices.blocked`. */
export interface InvoiceBlocker {
    key: "paying" | "phone" | "buyer" | "noLines" | "lineName" | "unavailable" | "address" | "amounts" | "zeroTotal";
    /** The row's name, for `unavailable`. */
    name?: string;
}

/** What stops a save: only what the API would refuse. An empty draft saves. */
export function saveBlocker(state: InvoiceFormState, { paying = false }: { paying?: boolean } = {}): InvoiceBlocker | null {
    if (paying) return { key: "paying" };
    if (buyerErrors(state.buyer).length > 0) return { key: "buyer" };
    if (state.lines.some((line) => line.name.trim() === "")) return { key: "lineName" };
    if (addressIncomplete(state)) return { key: "address" };
    if (formTotals(state).computation === null) return { key: "amounts" };
    return null;
}

/** The first reason the document cannot be sent, in the order the page reads. */
export function sendBlocker(
    state: InvoiceFormState,
    { paying = false, warnings }: { paying?: boolean; warnings?: ReadonlyMap<string, SalesInvoiceWarning[]> } = {},
): InvoiceBlocker | null {
    if (paying) return { key: "paying" };
    if (state.buyer.phone.trim() === "") return { key: "phone" };
    if (buyerErrors(state.buyer).length > 0) return { key: "buyer" };
    if (state.lines.length === 0) return { key: "noLines" };
    const gone = state.lines.find((line) => line.kind === "product" && isUnavailable(warnings?.get(line.key)));
    if (gone !== undefined) return { key: "unavailable", name: gone.name };
    const save = saveBlocker(state);
    if (save !== null) return save;
    const total = formTotals(state).computation?.grandTotal ?? 0;
    return total <= 0 ? { key: "zeroTotal" } : null;
}

const text = (value: string): string | null => value.trim() || null;
const digitsOrNull = (value: string): string | null => text(toEnglishDigits(value));

function writeBuyer(buyer: InvoiceFormBuyer): SalesInvoiceWriteRequest["buyer"] {
    const company = buyer.kind === "company";
    return {
        kind: buyer.kind,
        first_name: text(buyer.first_name),
        last_name: text(buyer.last_name),
        phone: buyer.phone.trim() === "" ? null : (normalizeIranianMobile(buyer.phone) ?? buyer.phone.trim()),
        company_name: company ? text(buyer.company_name) : null,
        national_code: company ? null : digitsOrNull(buyer.national_code),
        company_national_id: company ? digitsOrNull(buyer.company_national_id) : null,
        economic_code: company ? digitsOrNull(buyer.economic_code) : null,
        registration_number: company ? digitsOrNull(buyer.registration_number) : null,
        postal_code: company ? digitsOrNull(buyer.postal_code) : null,
    };
}

function writeAddress(state: InvoiceFormState): SalesInvoiceWriteRequest["address"] {
    if (state.addressMode === "customer") return null;
    const { address } = state;
    return {
        recipient_name: recipientName(state),
        recipient_phone: normalizeIranianMobile(address.phone) ?? text(address.phone),
        country: address.country || "IR",
        region_id: address.region_id,
        region_text: text(address.province),
        city: text(address.city),
        address_line_1: address.address_line_1.trim(),
        address_line_2: text(address.address_line_2),
        postcode: digitsOrNull(address.postcode),
        plaque: text(address.plaque),
        unit: text(address.unit),
    };
}

function writeShipping({ shipping }: InvoiceFormState): SalesInvoiceWriteRequest["shipping"] {
    if (shipping.mode === "none") return { mode: "none" };
    return {
        mode: shipping.mode,
        method_code: shipping.mode === "method" ? shipping.methodCode : null,
        title: text(shipping.title),
        amount: shipping.amount,
    };
}

/**
 * Whether a save says anything about the address. One the member did not touch stays out of the body:
 * the customer may have typed theirs on the payment page since the document was loaded (§2.4), and a
 * `null` would erase it. Without shipping the API drops the address by itself.
 */
function writesAddress(state: InvoiceFormState): boolean {
    if (state.shipping.mode === "none") return false;
    if (state.addressMode === "customer") return state.hasStoredAddress;
    return state.addressEdited || !state.hasStoredAddress;
}

/** The whole document as a save sends it. The first save adds `client_ref`, an update `expected_version`. */
export function writeBody(state: InvoiceFormState): SalesInvoiceWriteRequest {
    return {
        kind: state.kind,
        ...(state.customerTouched ? { customer_id: state.customerId } : {}),
        buyer: writeBuyer(state.buyer),
        ...(writesAddress(state) ? { address: writeAddress(state) } : {}),
        lines: state.lines.map((line) => ({
            ...(line.id === null ? {} : { id: line.id }),
            kind: line.kind,
            product_id: line.productId,
            variation_id: line.variationId,
            name: line.name.trim(),
            sku: line.sku,
            unit: line.unit.trim() || DEFAULT_UNIT,
            quantity_milli: line.quantityMilli,
            unit_price: line.unitPrice,
            discount: line.discount,
            tax_rate_bp: line.taxRateBp,
            note: text(line.note),
        })),
        discount: state.discount,
        shipping: writeShipping(state),
        tax_enabled: state.taxEnabled,
        prices_include_tax: state.pricesIncludeTax,
        validity_hours: state.validityHours,
        reminder_enabled: state.reminderEnabled,
        notes_customer: text(state.notesCustomer),
        notes_internal: text(state.notesInternal),
    };
}

/** Whether a save would change anything: the two bodies differ. */
export function isDirty(state: InvoiceFormState, saved: InvoiceFormState): boolean {
    return JSON.stringify(writeBody(state)) !== JSON.stringify(writeBody(saved));
}

/** The parts of the form a version conflict can differ in, as keys under `SalesInvoices.parts`. */
export const FORM_PARTS = {
    kind: ["kind"],
    buyer: ["customerId", "customerTouched", "buyer"],
    lines: ["lines"],
    shipping: ["shipping"],
    address: ["address", "addressMode", "addressEdited"],
    discount: ["discount"],
    tax: ["taxEnabled", "pricesIncludeTax"],
    terms: ["validityHours", "reminderEnabled"],
    notes: ["notesCustomer", "notesInternal"],
} as const satisfies Record<string, readonly (keyof InvoiceFormState)[]>;
export type FormPart = keyof typeof FORM_PARTS;

const partOf = (state: InvoiceFormState, part: FormPart) => JSON.stringify(FORM_PARTS[part].map((key) => state[key]));

/** What this member changed since `base`, the version their edits started from. */
export function changedParts(state: InvoiceFormState, base: InvoiceFormState): FormPart[] {
    return (Object.keys(FORM_PARTS) as FormPart[]).filter((part) => partOf(state, part) !== partOf(base, part));
}

/** The member's own changes put back on top of a newer version («اعمال دوبارهٔ تغییرات من»). */
export function reapplyParts(latest: InvoiceFormState, mine: InvoiceFormState, parts: readonly FormPart[]): InvoiceFormState {
    const next = { ...latest };
    const known = new Set(latest.lines.map((line) => line.id));
    for (const part of parts) for (const key of FORM_PARTS[part]) Object.assign(next, { [key]: mine[key] });
    /** Only who types the address changed, not the address itself: the newer document's own one stands. */
    if (!next.addressEdited) next.address = latest.address;
    /** A row the colleague removed comes back as a new one: its stored id is gone. */
    next.lines = next.lines.map((line) => (line.id !== null && !known.has(line.id) ? { ...line, id: null } : line));
    return next;
}

/** The form moved onto a newer document, with everything changed since `base` kept. */
export function rebaseForm(latest: InvoiceFormState, mine: InvoiceFormState, base: InvoiceFormState): InvoiceFormState {
    return reapplyParts(latest, mine, changedParts(mine, base));
}

/** A later write of the same document: a draft's version never moves, and a customer's address entry moves none. */
export function isNewerInvoice(invoice: SalesInvoice, than: SalesInvoice): boolean {
    if (invoice.version !== than.version) return invoice.version > than.version;
    return Date.parse(invoice.updated_at ?? "") > Date.parse(than.updated_at ?? "");
}

/** What unsaved edits were typed over: a draft's last write, a sent document's version, `null` for a new one. */
export function documentRevision(invoice: SalesInvoice | null): string | null {
    if (invoice === null) return null;
    return invoice.status === "draft" ? `draft:${invoice.updated_at}` : `v${invoice.version}`;
}
