import type { HttpContext } from "@adonisjs/core/http";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { type InvoiceComputation, computeInvoice, validateInvoiceInput, wholeTomanPrice } from "@raayti/invoicing";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import { AiErrors } from "#exceptions/ai_error";
import { invoiceIssuesError, salesInvoiceError } from "#exceptions/sales_invoice_error";
import Customer from "#models/customer";
import Product from "#models/product";
import ProductVariation from "#models/product_variation";
import Region from "#models/region";
import SalesInvoice, { type SalesInvoiceAddress, type SalesInvoiceBuyer } from "#models/sales_invoice";
import SalesInvoiceEvent from "#models/sales_invoice_event";
import SalesInvoiceLine from "#models/sales_invoice_line";
import { recordAudit } from "#services/admin_audit_log_service";
import { assertShopperTextsSafe, type ShopperText } from "#services/ai/dlp";
import { grantOf, refuseChangeForGrant } from "#services/ai/field_refusals";
import type { McpRequestContext } from "#services/ai/grant_types";
import { preloadDeals } from "#services/merchandising/deal_rules";
import { toLatinDigits } from "#services/messaging/phone";
import { resolveVariantTerms, withVariantTerms } from "#services/order_variant_terms";
import { resolvePrice } from "#services/price_resolver";
import { customerPhone, resolveSalesInvoiceCustomer } from "#services/sales_invoices/customers";
import {
    contentSnapshot,
    type DocumentContent,
    invoiceInput,
    type LineContent,
    storedComputation,
    storedContent,
} from "#services/sales_invoices/document_view";
import {
    createEffects,
    type InvoiceRuleState,
    type SalesInvoiceActorKind,
    type SalesInvoiceEventType,
    type SalesInvoiceKind,
    transition,
} from "#services/sales_invoices/invoice_rules";
import { readSalesInvoiceSettings, type SalesInvoiceSettings } from "#services/sales_invoices/invoice_settings";
import { paymentStates } from "#services/sales_invoices/payment_state";
import { contentChanges, contentHash } from "#services/sales_invoices/versions";
import SettingsService from "#services/settings_service";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { nextNumber } from "#services/tenant_numbering_service";
import type { SalesInvoiceLinePayload, SalesInvoiceWritePayload } from "#validators/admin/sales_invoice_validator";

/**
 * Writes of the admin sales-invoice API (`docs/invoices.md` §2.2, §2.4, §5.1, §5.5): create, save,
 * delete and duplicate. Every write recomputes the money with `@raayti/invoicing` and stores the
 * result; the status moves only through `invoice_rules#transition`. The editor saves explicitly (no
 * autosave), and a draft save is where the buyer's customer is found or created by phone, except for
 * an AI grant, which stores the buyer as typed and never resolves (no identity oracle through drafts).
 * Everything runs on the request transaction.
 */

/** «عدد», the unit a row gets when none is given. */
export const DEFAULT_UNIT = "عدد";
/** «هزینهٔ ارسال», the shipping title of a typed amount. */
export const DEFAULT_SHIPPING_TITLE = "هزینهٔ ارسال";

/** Who writes: a member in the dashboard, or a member's AI app (a grant). */
export interface Writer {
    userId: number | null;
    grant: McpRequestContext | undefined;
    actorKind: SalesInvoiceActorKind;
}

export function writerOf(ctx: HttpContext): Writer {
    const grant = grantOf(ctx);
    const user = ctx.auth?.user;
    return { userId: user ? Number(user.id) : null, grant, actorKind: grant ? "ai" : "member" };
}

/** The document `id` of this shop, optionally locked for the write; 404 `E_SALES_INVOICE_NOT_FOUND`. */
export async function findSalesInvoice(id: number, opts: { forUpdate?: boolean } = {}): Promise<SalesInvoice> {
    const query = SalesInvoice.query().where("id", id);
    if (opts.forUpdate) query.forUpdate();
    const invoice = await query.first();
    if (!invoice) throw salesInvoiceError("E_SALES_INVOICE_NOT_FOUND");
    return invoice;
}

/** A document's rows in `position` order. */
export async function salesInvoiceLines(invoiceId: number): Promise<SalesInvoiceLine[]> {
    return SalesInvoiceLine.query().where("invoice_id", invoiceId).orderBy("position", "asc");
}

/** Trimmed text, blank is `null`. */
function clean(value: string | null | undefined): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
}

/** Trimmed digits in Latin form, blank is `null`. */
function digits(value: string | null | undefined): string | null {
    const trimmed = clean(value);
    return trimmed === null ? null : toLatinDigits(trimmed);
}

/**
 * The buyer snapshot of a write, phone in E.164. A member's sent object replaces the stored one as a
 * whole (the editor sends every field). A grant's is merged field by field over the stored buyer: a
 * field left out keeps its stored value and `null` clears it, so an AI app can correct a name without
 * echoing the phone its masked answers never showed it (§5.5).
 */
function prepareBuyer(input: SalesInvoiceWritePayload["buyer"], base: SalesInvoiceBuyer, merge: boolean): SalesInvoiceBuyer {
    if (input === undefined) return base;
    const rawPhone = clean(input.phone);
    const phone = rawPhone === null ? null : customerPhone(rawPhone);
    if (rawPhone !== null && phone === null) throw salesInvoiceError("E_SALES_INVOICE_PHONE_INVALID", { field: "buyer.phone" });
    const pick = <T>(sent: unknown, value: T, stored: T | undefined): T | null =>
        merge && sent === undefined ? (stored ?? null) : value;
    return {
        kind: merge && input.kind === undefined ? (base.kind ?? "person") : (input.kind ?? "person"),
        first_name: pick(input.first_name, clean(input.first_name), base.first_name),
        last_name: pick(input.last_name, clean(input.last_name), base.last_name),
        phone: pick(input.phone, phone, base.phone),
        company_name: pick(input.company_name, clean(input.company_name), base.company_name),
        national_code: pick(input.national_code, digits(input.national_code), base.national_code),
        company_national_id: pick(input.company_national_id, digits(input.company_national_id), base.company_national_id),
        economic_code: pick(input.economic_code, digits(input.economic_code), base.economic_code),
        registration_number: pick(input.registration_number, digits(input.registration_number), base.registration_number),
        postal_code: pick(input.postal_code, digits(input.postal_code), base.postal_code),
    };
}

/**
 * The member-entered delivery address of a write (`source: member`), else the stored one. Its region
 * must exist in its country: the order written at the pay click references it, so an unknown one would
 * only fail there, in front of the customer.
 */
async function prepareAddress(
    input: SalesInvoiceWritePayload["address"],
    base: SalesInvoiceAddress | null,
): Promise<SalesInvoiceAddress | null> {
    if (input === undefined) return base;
    if (input === null) return null;
    const country = (input.country ?? "IR").toUpperCase();
    const regionId = input.region_id ?? null;
    if (regionId !== null && !(await Region.query().where("id", regionId).where("country_code", country).first())) {
        throw salesInvoiceError("E_SALES_INVOICE_REGION_NOT_FOUND", { field: "address.region_id" });
    }
    return {
        recipient_name: input.recipient_name,
        recipient_phone: clean(input.recipient_phone),
        country,
        region_id: regionId,
        region_text: clean(input.region_text),
        city: clean(input.city),
        address_line_1: input.address_line_1,
        address_line_2: clean(input.address_line_2),
        postcode: digits(input.postcode),
        plaque: clean(input.plaque),
        unit: clean(input.unit),
        source: "member",
    };
}

/** The catalog a write's new product rows name, loaded once. */
interface Catalog {
    products: Map<number, Product>;
    variations: Map<number, ProductVariation>;
}

async function loadCatalog(inputs: readonly SalesInvoiceLinePayload[]): Promise<Catalog> {
    const productIds = [
        ...new Set(inputs.flatMap((line) => (line.kind === "product" && line.product_id ? [line.product_id] : []))),
    ];
    const variationIds = [
        ...new Set(inputs.flatMap((line) => (line.kind === "product" && line.variation_id ? [line.variation_id] : []))),
    ];
    const products = new Map<number, Product>();
    const variations = new Map<number, ProductVariation>();
    if (productIds.length > 0) {
        const rows = await Product.query().whereIn("id", productIds).preload("deals", preloadDeals).preload("translations");
        for (const product of rows) products.set(Number(product.id), product);
    }
    if (variationIds.length > 0) {
        for (const variation of await ProductVariation.query().whereIn("id", variationIds)) {
            variations.set(Number(variation.id), variation);
        }
    }
    return { products, variations };
}

/** A product's name in `locale`, else Persian, else any translation. */
function productName(product: Product, locale: string): string {
    const translations = product.translations ?? [];
    const pick =
        translations.find((row) => row.locale === locale) ?? translations.find((row) => row.locale === "fa") ?? translations[0];
    return pick?.name?.trim() || `#${product.id}`;
}

/**
 * The rows of a write. A row carrying the `id` of a stored product row with the same product keeps
 * that row's catalog snapshot (a deleted product or variation stays a deleted one, the catalog price
 * stays the price when it was added). A new product row is read from the catalog: an unknown or
 * trashed product, or a variation of another product, is 422 `E_SALES_INVOICE_PRODUCT_NOT_FOUND`;
 * a variable product needs its variation (`E_SALES_INVOICE_VARIATION_REQUIRED`). The name, SKU,
 * unit price and variation terms default from the catalog. The name is the product's alone, because
 * every surface prints the variation terms beside it; the price is the catalog's in whole Toman, the
 * step a document takes, while `catalogPrice` keeps the real one.
 */
async function prepareLines(
    inputs: readonly SalesInvoiceLinePayload[],
    stored: readonly SalesInvoiceLine[],
    defaultTaxRateBp: number,
    locale: string,
): Promise<LineContent[]> {
    const storedById = new Map(stored.map((line) => [Number(line.id), line]));
    const continued = (input: SalesInvoiceLinePayload): SalesInvoiceLine | null => {
        if (input.kind !== "product" || input.id === undefined) return null;
        const line = storedById.get(input.id);
        if (!line || line.kind !== "product") return null;
        const storedProduct = line.productId === null ? null : Number(line.productId);
        if (input.product_id !== undefined && (input.product_id ?? null) !== storedProduct) return null;
        const storedVariation = line.variationIdSnapshot ?? line.variationId;
        const sentVariation = input.variation_id ?? null;
        if (input.variation_id !== undefined && sentVariation !== (storedVariation === null ? null : Number(storedVariation))) {
            return null;
        }
        return line;
    };

    const fresh = inputs.filter((input) => input.kind === "product" && continued(input) === null);
    const catalog = await loadCatalog(fresh);
    const termIds = fresh.flatMap((input) => (input.variation_id ? [input.variation_id] : []));
    const terms = await resolveVariantTerms(termIds, locale);

    return inputs.map((input, index) => {
        const common = {
            unit: input.unit === undefined ? DEFAULT_UNIT : clean(input.unit),
            quantityMilli: input.quantity_milli,
            discountKind: input.discount?.kind ?? "none",
            discountValue: input.discount?.value ?? 0,
            taxRateBp: input.tax_rate_bp ?? defaultTaxRateBp,
            note: clean(input.note),
        } as const;
        if (input.kind === "custom") {
            return {
                ...common,
                kind: "custom",
                productId: null,
                variationId: null,
                variationIdSnapshot: null,
                name: input.name ?? "",
                sku: clean(input.sku),
                unitPrice: input.unit_price ?? 0,
                catalogPrice: null,
                attributesSnapshot: {},
            } satisfies LineContent;
        }

        const kept = continued(input);
        if (kept) {
            return {
                ...common,
                kind: "product",
                productId: kept.productId === null ? null : Number(kept.productId),
                variationId: kept.variationId === null ? null : Number(kept.variationId),
                variationIdSnapshot: kept.variationIdSnapshot === null ? null : Number(kept.variationIdSnapshot),
                name: input.name ?? kept.name,
                sku: input.sku === undefined ? kept.sku : clean(input.sku),
                unitPrice: input.unit_price ?? Number(kept.unitPrice),
                catalogPrice: kept.catalogPrice === null ? null : Number(kept.catalogPrice),
                attributesSnapshot: (kept.attributesSnapshot as Record<string, unknown> | null) ?? {},
            } satisfies LineContent;
        }

        const product = input.product_id ? catalog.products.get(input.product_id) : undefined;
        if (!product || product.deletedAt) {
            throw salesInvoiceError("E_SALES_INVOICE_PRODUCT_NOT_FOUND", { field: `lines.${index}.product_id`, line: index });
        }
        let variation: ProductVariation | null = null;
        if (input.variation_id) {
            variation = catalog.variations.get(input.variation_id) ?? null;
            if (!variation || variation.deletedAt || Number(variation.productId) !== Number(product.id)) {
                throw salesInvoiceError("E_SALES_INVOICE_PRODUCT_NOT_FOUND", {
                    field: `lines.${index}.variation_id`,
                    line: index,
                });
            }
        } else if (product.type === "variable") {
            throw salesInvoiceError("E_SALES_INVOICE_VARIATION_REQUIRED", { field: `lines.${index}.variation_id`, line: index });
        }
        const variantTerms = variation === null ? undefined : terms.get(Number(variation.id));
        const price = resolvePrice(product, variation).effectivePrice;
        const catalogPrice = price === null || price === undefined ? null : Number(price);
        return {
            ...common,
            kind: "product",
            productId: Number(product.id),
            variationId: variation === null ? null : Number(variation.id),
            variationIdSnapshot: variation === null ? null : Number(variation.id),
            name: input.name ?? productName(product, locale),
            sku: input.sku === undefined ? (variation?.sku ?? product.sku ?? null) : clean(input.sku),
            unitPrice: input.unit_price ?? wholeTomanPrice(catalogPrice ?? 0),
            catalogPrice,
            attributesSnapshot: withVariantTerms({}, variantTerms),
        } satisfies LineContent;
    });
}

/** The shipping fields of a write, else the stored ones; `none` clears the address too. */
function prepareShipping(input: SalesInvoiceWritePayload["shipping"], base: DocumentContent) {
    if (input === undefined) {
        return {
            shippingMode: base.shippingMode,
            shippingMethodCode: base.shippingMethodCode,
            shippingTitle: base.shippingTitle,
            shippingAmount: base.shippingAmount,
        };
    }
    if (input.mode === "none") {
        return { shippingMode: "none" as const, shippingMethodCode: null, shippingTitle: null, shippingAmount: 0 };
    }
    return {
        shippingMode: input.mode,
        shippingMethodCode: input.mode === "method" ? clean(input.method_code) : null,
        shippingTitle: clean(input.title) ?? (input.mode === "amount" ? DEFAULT_SHIPPING_TITLE : null),
        shippingAmount: input.amount ?? 0,
    };
}

/** The content a write produces from the request over `base` (fields left out keep `base`). */
async function prepareContent(
    payload: SalesInvoiceWritePayload,
    base: DocumentContent,
    stored: readonly SalesInvoiceLine[],
    settings: SalesInvoiceSettings,
    locale: string,
    mergeBuyer: boolean,
): Promise<DocumentContent> {
    const shipping = prepareShipping(payload.shipping, base);
    const address = await prepareAddress(payload.address, base.address);
    return {
        kind: payload.kind ?? base.kind,
        buyer: prepareBuyer(payload.buyer, base.buyer, mergeBuyer),
        address: shipping.shippingMode === "none" ? null : address,
        discountKind: payload.discount?.kind ?? base.discountKind,
        discountValue: payload.discount === undefined ? base.discountValue : payload.discount.value,
        ...shipping,
        taxEnabled: payload.tax_enabled ?? base.taxEnabled,
        pricesIncludeTax: payload.prices_include_tax ?? base.pricesIncludeTax,
        notesCustomer: payload.notes_customer === undefined ? base.notesCustomer : clean(payload.notes_customer),
        lines: payload.lines === undefined ? base.lines : await prepareLines(payload.lines, stored, settings.taxRateBp, locale),
    };
}

/**
 * The money of `content`, or 422 with every issue. A draft may be empty (`save` rules); a sent
 * document stays sendable (`send` rules: rows, a total above zero, a buyer mobile), because its
 * customer may open the link at any moment.
 */
function compute(content: DocumentContent, purpose: "save" | "send" = "save"): InvoiceComputation {
    const input = invoiceInput(content);
    const issues = validateInvoiceInput(input, { purpose });
    if (purpose === "send" && !content.buyer.phone) {
        throw salesInvoiceError("E_SALES_INVOICE_PHONE_REQUIRED", { field: "buyer.phone" });
    }
    if (issues.length > 0) throw invoiceIssuesError(issues);
    return computeInvoice(input);
}

/**
 * The shopper-visible texts a grant writes pass DLP (`docs/invoices.md` §5.5): the customer note and
 * each row's name, unit and note. Only values the stored document does not already hold are checked,
 * so the shop's own text is never blamed on the AI app.
 */
async function assertGrantTextsSafe(
    grant: McpRequestContext | undefined,
    next: DocumentContent,
    previous: DocumentContent | null,
): Promise<void> {
    if (!grant) return;
    const known = new Set<string>();
    for (const line of previous?.lines ?? []) {
        for (const value of [line.name, line.unit, line.note]) if (value) known.add(value);
    }
    const texts: ShopperText[] = [{ field: "notes_customer", value: next.notesCustomer, previous: previous?.notesCustomer }];
    next.lines.forEach((line, index) => {
        for (const [field, value] of [
            ["name", line.name],
            ["unit", line.unit],
            ["note", line.note],
        ] as const) {
            if (value && !known.has(value)) texts.push({ field: `lines.${index}.${field}`, value });
        }
    });
    await assertShopperTextsSafe(texts, grant);
}

/** A live customer of this shop, or 422 `E_SALES_INVOICE_CUSTOMER_NOT_FOUND`. */
async function liveCustomer(id: number): Promise<Customer> {
    const customer = await Customer.query().where("id", id).whereNull("deleted_at").first();
    if (!customer) throw salesInvoiceError("E_SALES_INVOICE_CUSTOMER_NOT_FOUND", { field: "customer_id" });
    return customer;
}

/** `id` while it is still a live customer, else `null`: a deleted one is only marked, so no key refuses it. */
async function liveCustomerId(id: bigint | number | null): Promise<number | null> {
    if (id === null) return null;
    const customer = await Customer.query().where("id", Number(id)).whereNull("deleted_at").first();
    return customer === null ? null : Number(customer.id);
}

/**
 * A buyer with its blank name and phone filled from a member's picked customer. Never for a grant:
 * its write answers keep the buyer's names, so filling them from any customer id would read customers
 * uncounted (`admin.customers.show` counts the same names); a grant links the id and keeps its typed
 * buyer (§5.5).
 */
function buyerFromCustomer(buyer: SalesInvoiceBuyer, customer: Customer): SalesInvoiceBuyer {
    return {
        ...buyer,
        first_name: buyer.first_name ?? clean(customer.firstName),
        last_name: buyer.last_name ?? clean(customer.lastName),
        phone: buyer.phone ?? customerPhone(customer.phone),
    };
}

/** Where the document's customer stands after a write. */
interface CustomerLink {
    customerId: number | null;
    createdHere: boolean;
}

/** The customer a write picks by id (`customer_id`), or `null` when it picks none. */
async function pickedCustomer(payload: SalesInvoiceWritePayload): Promise<Customer | null> {
    if (payload.customer_id === undefined || payload.customer_id === null) return null;
    return liveCustomer(payload.customer_id);
}

/**
 * The customer after a write (§5.1, §5.5). A picked `customer_id` wins. Otherwise a dashboard save
 * with a valid buyer mobile finds or creates the customer by phone, except that a customer the member
 * picked earlier stays while the buyer phone is unchanged (a typed phone that differs from the picked
 * customer's own never relinks it or creates a guest); with no phone, a customer picked earlier stays
 * only while the buyer still has no phone. A grant never resolves: it keeps the stored customer, or
 * names one by id on a draft that has none yet (changing a linked draft's customer is refused earlier).
 */
async function linkCustomer(
    payload: SalesInvoiceWritePayload,
    picked: Customer | null,
    buyer: SalesInvoiceBuyer,
    current: { customerId: number | null; createdHere: boolean; buyerPhone: string | null; sent: boolean },
    writer: Writer,
): Promise<CustomerLink> {
    if (picked) {
        const same = Number(picked.id) === current.customerId;
        return { customerId: Number(picked.id), createdHere: same && current.createdHere };
    }
    if (writer.grant) {
        const customerId = payload.customer_id === null ? null : current.customerId;
        return { customerId, createdHere: customerId !== null && current.createdHere };
    }
    if (buyer.phone) {
        const unchanged =
            payload.customer_id === undefined &&
            current.customerId !== null &&
            !current.createdHere &&
            buyer.phone === current.buyerPhone;
        if (unchanged) return { customerId: current.customerId, createdHere: false };
        const resolved = await resolveSalesInvoiceCustomer({
            phone: buyer.phone,
            firstName: buyer.first_name ?? null,
            lastName: buyer.last_name ?? null,
            currentCustomerId: current.customerId,
            createdHere: current.createdHere,
            sent: current.sent,
        });
        return { customerId: Number(resolved.customer.id), createdHere: resolved.createdHere };
    }
    const keep = payload.customer_id !== null && current.buyerPhone === null && current.customerId !== null;
    return { customerId: keep ? current.customerId : null, createdHere: keep && current.createdHere };
}

/** Writes the content columns and the cached totals onto the row (not saved). */
function applyContent(invoice: SalesInvoice, content: DocumentContent, computation: InvoiceComputation): void {
    invoice.kind = content.kind;
    invoice.buyer = content.buyer;
    invoice.address = content.address;
    invoice.requiresAddress = content.shippingMode !== "none";
    invoice.discountKind = content.discountKind;
    invoice.discountValue = content.discountValue;
    invoice.shippingMode = content.shippingMode;
    invoice.shippingMethodCode = content.shippingMethodCode;
    invoice.shippingTitle = content.shippingTitle;
    invoice.shippingAmount = content.shippingAmount;
    invoice.taxEnabled = content.taxEnabled;
    invoice.pricesIncludeTax = content.pricesIncludeTax;
    invoice.notesCustomer = content.notesCustomer;
    invoice.subtotal = computation.subtotal;
    invoice.lineDiscountTotal = computation.lineDiscountTotal;
    invoice.discountTotal = computation.discountTotal;
    invoice.taxTotal = computation.taxTotal;
    invoice.shippingTotal = computation.shippingTotal;
    invoice.grandTotal = computation.grandTotal;
}

/** Replaces the document's rows with `content.lines` (positions 0…n−1) and their cached amounts. */
async function writeLines(
    invoiceId: number,
    content: DocumentContent,
    computation: InvoiceComputation,
    trx: TransactionClientContract,
): Promise<void> {
    await SalesInvoiceLine.query({ client: trx }).where("invoice_id", invoiceId).delete();
    if (content.lines.length === 0) return;
    await SalesInvoiceLine.createMany(
        content.lines.map((line, position) => {
            const amounts = computation.lines[position]!;
            return {
                invoiceId,
                position,
                kind: line.kind,
                productId: line.productId,
                variationId: line.variationId,
                variationIdSnapshot: line.variationIdSnapshot,
                name: line.name,
                sku: line.sku,
                unit: line.unit,
                quantityMilli: line.quantityMilli,
                unitPrice: line.unitPrice,
                discountKind: line.discountKind,
                discountValue: line.discountValue,
                taxRateBp: line.taxRateBp,
                catalogPrice: line.catalogPrice,
                attributesSnapshot: line.attributesSnapshot,
                note: line.note,
                base: amounts.base,
                lineDiscount: amounts.lineDiscount,
                net: amounts.net,
                invoiceDiscountShare: amounts.invoiceDiscountShare,
                taxable: amounts.taxable,
                tax: amounts.tax,
                total: amounts.total,
            };
        }),
        { client: trx },
    );
}

/** Appends one history event. */
export async function writeEvent(
    invoice: SalesInvoice,
    type: SalesInvoiceEventType,
    writer: Writer,
    payload: Record<string, unknown>,
    trx: TransactionClientContract,
): Promise<void> {
    await SalesInvoiceEvent.create(
        {
            invoiceId: invoice.id,
            type,
            version: invoice.version,
            actorKind: writer.actorKind,
            actorUserId: writer.userId,
            payload,
            occurredAt: DateTime.utc(),
        },
        { client: trx },
    );
}

/** The fields of a version snapshot event (`sent`, `updated`): the content plus the customer id. */
export function snapshotPayload(invoice: SalesInvoice, snapshot: ReturnType<typeof contentSnapshot>) {
    return { ...snapshot, customer_id: invoice.customerId === null ? null : Number(invoice.customerId) };
}

/** What the transition table reads of a stored document (`settled` from its payment state). */
export function ruleState(invoice: SalesInvoice, settled = false): InvoiceRuleState {
    return {
        status: invoice.status,
        kind: invoice.kind,
        version: invoice.version,
        expiresAt: invoice.expiresAt?.toJSDate() ?? null,
        proformaNumber: invoice.proformaNumber === null ? null : Number(invoice.proformaNumber),
        invoiceNumber: invoice.invoiceNumber === null ? null : Number(invoice.invoiceNumber),
        requiresAddress: invoice.requiresAddress,
        hasAddress: invoice.address !== null,
        settled,
    };
}

/** The content a new document starts from: empty, with the invoice settings' defaults. */
function emptyContent(kind: SalesInvoiceKind, settings: SalesInvoiceSettings): DocumentContent {
    return {
        kind,
        buyer: {},
        address: null,
        discountKind: "none",
        discountValue: 0,
        shippingMode: "none",
        shippingMethodCode: null,
        shippingTitle: null,
        shippingAmount: 0,
        taxEnabled: settings.taxEnabled,
        pricesIncludeTax: settings.pricesIncludeTax,
        notesCustomer: null,
        lines: [],
    };
}

/** The audit payload of a write: ids, version, kind and total; never the buyer's phone. */
export function auditPayload(invoice: SalesInvoice, extra: Record<string, unknown> = {}) {
    return {
        kind: invoice.kind,
        status: invoice.status,
        version: invoice.version,
        grand_total: Number(invoice.grandTotal),
        customer_id: invoice.customerId === null ? null : Number(invoice.customerId),
        ...extra,
    };
}

/**
 * `POST /admin/sales-invoices`: a new draft (§2.2 "(none) → create"). A proforma takes its number at
 * once. `client_ref` makes the first save idempotent: a repeat (a double click, a retried request)
 * answers the row the first one made (`created: false`), serialised by an advisory lock on the ref.
 */
export async function createSalesInvoice(
    ctx: HttpContext,
    payload: SalesInvoiceWritePayload & { client_ref: string; kind: SalesInvoiceKind },
): Promise<{ invoice: SalesInvoice; created: boolean }> {
    const trx = currentTrx();
    const writer = writerOf(ctx);
    await trx.rawQuery("SELECT pg_advisory_xact_lock(hashtext(?))", [
        `sales-invoice-ref:${currentTenantId()}:${payload.client_ref}`,
    ]);
    const existing = await SalesInvoice.query({ client: trx }).where("client_ref", payload.client_ref).first();
    if (existing) return { invoice: existing, created: false };

    const settings = await readSalesInvoiceSettings();
    const base = emptyContent(payload.kind, settings);
    const content = await prepareContent(payload, base, [], settings, ctx.i18n?.locale ?? "fa", Boolean(writer.grant));
    const picked = await pickedCustomer(payload);
    if (picked && !writer.grant) content.buyer = buyerFromCustomer(content.buyer, picked);
    const computation = compute(content);
    await assertGrantTextsSafe(writer.grant, content, null);
    const link = await linkCustomer(
        payload,
        picked,
        content.buyer,
        { customerId: null, createdHere: false, buyerPhone: null, sent: false },
        writer,
    );

    const effects = createEffects(payload.kind);
    const invoice = new SalesInvoice();
    invoice.useTransaction(trx);
    invoice.status = effects.to;
    invoice.clientRef = payload.client_ref;
    invoice.version = 1;
    invoice.currencyDisplay =
        (await new SettingsService().get<string>("general", "currency_display", "IRT")) === "IRR" ? "IRR" : "IRT";
    applyContent(invoice, content, computation);
    invoice.customerId = link.customerId;
    invoice.customerCreatedHere = link.createdHere;
    invoice.validityHours = payload.validity_hours ?? settings.validityHours;
    invoice.reminderEnabled = payload.reminder_enabled ?? settings.reminderEnabled;
    invoice.notesInternal = payload.notes_internal === undefined ? null : clean(payload.notes_internal);
    invoice.createdVia = writer.grant ? "mcp" : "admin";
    invoice.createdByUserId = writer.userId;
    invoice.updatedByUserId = writer.userId;
    invoice.attributes = {};
    if (effects.allocateProformaNumber) invoice.proformaNumber = await nextNumber("proforma");
    await invoice.save();
    /** Read back the columns the database defaults (view count, link and payment columns). */
    await invoice.refresh();
    await writeLines(Number(invoice.id), content, computation, trx);
    for (const type of effects.events) await writeEvent(invoice, type, writer, { kind: invoice.kind }, trx);
    await recordAudit({
        ctx,
        action: "sales_invoice.create",
        entityKind: "sales_invoice",
        entityId: invoice.id,
        payload: auditPayload(invoice),
        trx,
    });
    return { invoice, created: true };
}

/** Whether the document was written after the `updated_at` a save started from (compared as an instant). */
function isStaleWrite(invoice: SalesInvoice, expected: string | undefined): boolean {
    return expected !== undefined && Date.parse(expected) !== invoice.updatedAt?.toMillis();
}

/**
 * `PUT /admin/sales-invoices/{id}` (§2.2 save rows, §2.4). A draft is overwritten in place with no
 * version and no event (a kind change writes `kind_changed`, and a switch to proforma takes a number).
 * A draft's version never moves, so an editor that started from one sends `expected_updated_at`, and any
 * write since then (a colleague's, an AI app's, a send) refuses the save like a stale version does.
 * An open document refuses while a payment is live, refuses a kind change and a stale
 * `expected_version`, and a content change bumps the version with an `updated` event that carries the
 * full snapshot and a change summary. A same-content save writes nothing and answers `changed: false`
 * (members-only fields, the internal note, validity and reminder, are written without a version).
 * A grant may change drafts only (403 `E_MCP_DRAFT_ONLY`), never their kind, and never the customer or
 * the buyer phone of a draft that already has a customer (422 `E_MCP_FIELD_FORBIDDEN`). A draft
 * switched to a direct invoice drops its proforma number.
 */
export async function updateSalesInvoice(
    ctx: HttpContext,
    id: number,
    payload: SalesInvoiceWritePayload,
): Promise<{ invoice: SalesInvoice; changed: boolean }> {
    const trx = currentTrx();
    const writer = writerOf(ctx);
    const invoice = await findSalesInvoice(id, { forUpdate: true });
    if (writer.grant) {
        if (invoice.status !== "draft") throw AiErrors.draftOnly();
        if (payload.kind !== undefined && payload.kind !== invoice.kind) throw AiErrors.fieldForbidden("kind");
    }
    const { paying, settled } = (await paymentStates([invoice])).get(Number(invoice.id))!;
    /** Locked before the content is read, so a paid document answers 409 and never a 422 about its rows. */
    if (settled || invoice.status === "paid" || invoice.status === "cancelled") throw salesInvoiceError("E_SALES_INVOICE_LOCKED");
    if (isStaleWrite(invoice, payload.expected_updated_at)) {
        throw salesInvoiceError("E_SALES_INVOICE_VERSION_CONFLICT", { version: invoice.version });
    }
    const lines = await salesInvoiceLines(Number(invoice.id));
    const settings = await readSalesInvoiceSettings();
    const before = storedContent(invoice, lines);
    const content = await prepareContent(payload, before, lines, settings, ctx.i18n?.locale ?? "fa", Boolean(writer.grant));
    if (writer.grant && invoice.customerId !== null) {
        refuseChangeForGrant(ctx, "customer_id", payload.customer_id, Number(invoice.customerId));
    }
    const picked = await pickedCustomer(payload);
    if (picked && !writer.grant) content.buyer = buyerFromCustomer(content.buyer, picked);
    const computation = compute(content, invoice.status === "open" ? "send" : "save");
    if (writer.grant && invoice.customerId !== null) {
        refuseChangeForGrant(ctx, "buyer.phone", content.buyer.phone ?? null, before.buyer.phone ?? null);
    }
    await assertGrantTextsSafe(writer.grant, content, before);

    const beforeSnapshot = contentSnapshot(before, storedComputation(invoice, lines));
    const afterSnapshot = contentSnapshot(content, computation);
    const contentChanged = contentHash(beforeSnapshot) !== contentHash(afterSnapshot);
    const result = transition(
        ruleState(invoice, settled),
        {
            type: "save",
            contentChanged,
            kind: content.kind,
            expectedVersion: payload.expected_version ?? null,
        },
        DateTime.utc().toJSDate(),
        paying,
    );
    if (!result.ok) {
        const meta = result.error === "E_SALES_INVOICE_VERSION_CONFLICT" ? { version: invoice.version } : {};
        throw salesInvoiceError(result.error, meta);
    }
    const effects = result.effects;

    let changed = false;
    if (effects.resolveCustomer || writer.grant || picked) {
        const link = await linkCustomer(
            payload,
            picked,
            content.buyer,
            {
                customerId: invoice.customerId === null ? null : Number(invoice.customerId),
                createdHere: invoice.customerCreatedHere,
                buyerPhone: before.buyer.phone ?? null,
                sent: invoice.sentAt !== null,
            },
            writer,
        );
        const current = invoice.customerId === null ? null : Number(invoice.customerId);
        if (link.customerId !== current || link.createdHere !== invoice.customerCreatedHere) {
            invoice.customerId = link.customerId;
            invoice.customerCreatedHere = link.createdHere;
            changed = true;
        }
    }

    const meta = {
        notesInternal: payload.notes_internal === undefined ? invoice.notesInternal : clean(payload.notes_internal),
        validityHours: payload.validity_hours ?? invoice.validityHours,
        reminderEnabled: payload.reminder_enabled ?? invoice.reminderEnabled,
    };
    if (
        meta.notesInternal !== invoice.notesInternal ||
        meta.validityHours !== invoice.validityHours ||
        meta.reminderEnabled !== invoice.reminderEnabled
    ) {
        invoice.notesInternal = meta.notesInternal;
        invoice.validityHours = meta.validityHours;
        invoice.reminderEnabled = meta.reminderEnabled;
        changed = true;
    }

    /**
     * A corrected buyer phone drops the number the link was last texted to: a renew or the reminder
     * would otherwise text the payable link to a number the member already knows is wrong (§2.5).
     */
    if ((content.buyer.phone ?? null) !== (before.buyer.phone ?? null)) invoice.smsRecipient = null;
    if (contentChanged) {
        applyContent(invoice, content, computation);
        changed = true;
    }
    if (effects.kind !== invoice.kind) invoice.kind = effects.kind;
    if (effects.allocateProformaNumber && invoice.proformaNumber === null) invoice.proformaNumber = await nextNumber("proforma");
    /**
     * A draft switched to a direct invoice drops its placeholder proforma number (§2.3 accepts the
     * gap), so a document never issued as a proforma never reads «بر اساس پیش‌فاکتور».
     */
    if (invoice.status === "draft" && invoice.kind === "invoice" && invoice.proformaNumber !== null) {
        invoice.proformaNumber = null;
        changed = true;
    }
    if (effects.bumpVersion && contentChanged) invoice.version += 1;
    if (effects.snapshotSeller && contentChanged) invoice.seller = settings.seller;
    if (!changed) return { invoice, changed: false };

    invoice.updatedByUserId = writer.userId;
    invoice.useTransaction(trx);
    await invoice.save();
    if (contentChanged) await writeLines(Number(invoice.id), content, computation, trx);
    for (const type of effects.events) {
        if (type === "updated" && contentChanged) {
            await writeEvent(
                invoice,
                type,
                writer,
                { snapshot: snapshotPayload(invoice, afterSnapshot), changes: contentChanges(beforeSnapshot, afterSnapshot) },
                trx,
            );
        } else if (type === "kind_changed") {
            await writeEvent(invoice, type, writer, { from: before.kind, to: invoice.kind }, trx);
        }
    }
    await recordAudit({
        ctx,
        action: "sales_invoice.update",
        entityKind: "sales_invoice",
        entityId: invoice.id,
        payload: auditPayload(invoice, { content_changed: contentChanged }),
        trx,
    });
    return { invoice, changed: true };
}

/** `DELETE /admin/sales-invoices/{id}`: drafts only, a hard delete (rows and events cascade). */
export async function deleteSalesInvoice(ctx: HttpContext, id: number): Promise<void> {
    const invoice = await findSalesInvoice(id, { forUpdate: true });
    const result = transition(ruleState(invoice), { type: "delete" }, DateTime.utc().toJSDate(), false);
    if (!result.ok) throw salesInvoiceError(result.error);
    const trx = currentTrx();
    await recordAudit({
        ctx,
        action: "sales_invoice.delete",
        entityKind: "sales_invoice",
        entityId: invoice.id,
        payload: auditPayload(invoice),
        trx,
    });
    invoice.useTransaction(trx);
    await invoice.delete();
}

/**
 * `POST /admin/sales-invoices/{id}/duplicate`: a new draft with the source's content, buyer and
 * customer (prices kept, not re-read from the catalog), its own proforma number when it is one, and a
 * `duplicated_from` event. Any document can be copied, a paid or cancelled one included. A customer
 * deleted since is left out; the copy's next save or its send finds or creates one by the buyer's phone.
 */
export async function duplicateSalesInvoice(ctx: HttpContext, id: number): Promise<SalesInvoice> {
    const trx = currentTrx();
    const writer = writerOf(ctx);
    const source = await findSalesInvoice(id);
    const lines = await salesInvoiceLines(Number(source.id));
    const result = transition(ruleState(source), { type: "duplicate" }, DateTime.utc().toJSDate(), false);
    if (!result.ok) throw salesInvoiceError(result.error);
    const content = storedContent(source, lines);
    const computation = storedComputation(source, lines);

    const copy = new SalesInvoice();
    copy.useTransaction(trx);
    copy.status = "draft";
    copy.clientRef = randomUUID();
    copy.version = 1;
    copy.currencyDisplay = source.currencyDisplay;
    applyContent(copy, content, computation);
    copy.customerId = await liveCustomerId(source.customerId);
    copy.customerCreatedHere = false;
    copy.validityHours = source.validityHours;
    copy.reminderEnabled = source.reminderEnabled;
    copy.notesInternal = source.notesInternal;
    copy.createdVia = writer.grant ? "mcp" : "admin";
    copy.createdByUserId = writer.userId;
    copy.updatedByUserId = writer.userId;
    copy.attributes = {};
    if (copy.kind === "proforma") copy.proformaNumber = await nextNumber("proforma");
    await copy.save();
    await copy.refresh();
    await writeLines(Number(copy.id), content, computation, trx);
    for (const type of result.effects.events) await writeEvent(copy, type, writer, { source_id: Number(source.id) }, trx);
    await recordAudit({
        ctx,
        action: "sales_invoice.duplicate",
        entityKind: "sales_invoice",
        entityId: copy.id,
        payload: auditPayload(copy, { source_id: Number(source.id) }),
        trx,
    });
    return copy;
}
