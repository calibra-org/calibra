import type { HttpContext } from "@adonisjs/core/http";
import { manifestFor } from "@raayti/composer/registry";
import { DateTime } from "luxon";

import { salesInvoiceError } from "#exceptions/sales_invoice_error";
import PaymentGateway from "#models/payment_gateway";
import Product from "#models/product";
import Region from "#models/region";
import type { SalesInvoiceAddress, SalesInvoiceBuyer } from "#models/sales_invoice";
import type SalesInvoice from "#models/sales_invoice";
import SalesInvoiceEvent from "#models/sales_invoice_event";
import type SalesInvoiceLine from "#models/sales_invoice_line";
import { throwIfErrors, validateAddressForCountry } from "#services/address_country_validator";
import { isBotUserAgent } from "#services/audience/visit_ingest";
import { loadPublishedDesign } from "#services/composer/published_design";
import { maskRecipient, normalizeIranianMobile, toLatinDigits } from "#services/messaging/phone";
import { snapshotVariantTerms } from "#services/order_variant_terms";
import { paymentAdapterRegistry } from "#services/payment_adapter_registry";
import { storedComputation, storedLineContent, totalsView } from "#services/sales_invoices/document_view";
import { displayState, transition } from "#services/sales_invoices/invoice_rules";
import { ruleState, salesInvoiceLines, writeEvent } from "#services/sales_invoices/invoice_service";
import { salesInvoiceByToken } from "#services/sales_invoices/links";
import { CUSTOMER_WRITER } from "#services/sales_invoices/payment";
import { paymentStates } from "#services/sales_invoices/payment_state";
import { lineWarnings, UNAVAILABLE_LINE_WARNINGS } from "#services/sales_invoices/warnings";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";
import { pickTranslation } from "#transformers/i18n_helpers";
import { toStorefrontPaymentMethod } from "#transformers/storefront_checkout_transformer";
import type { PublicSalesInvoiceAddressPayload } from "#validators/storefront/sales_invoice_validator";

/**
 * The document as its link shows it (`docs/invoices.md` §5.2, §11): what the customer needs to check
 * and pay, and nothing else. Phones and a person's national code are masked, because links are
 * forwarded; no customer id, member name, internal note, stock number or order internals ever leaves.
 */

/** `PublicSalesInvoiceLine`. */
function publicLine(line: SalesInvoiceLine, extras: { unavailable: boolean; slug: string | null }) {
    return {
        id: Number(line.id),
        kind: line.kind,
        name: line.name,
        sku: line.sku,
        variant_terms: snapshotVariantTerms(line.attributesSnapshot) ?? [],
        unit: line.unit,
        quantity_milli: Number(line.quantityMilli),
        unit_price: Number(line.unitPrice),
        line_discount: Number(line.lineDiscount),
        tax_rate_bp: line.taxRateBp,
        net: Number(line.net),
        tax: Number(line.tax),
        note: line.note,
        product_slug: extras.slug,
        issue: extras.unavailable ? ("unavailable" as const) : null,
    };
}

function maskedPhone(phone: string | null | undefined): string | null {
    return phone ? maskRecipient(normalizeIranianMobile(phone) ?? phone) : null;
}

/** All but the last four characters hidden. */
function maskedCode(code: string | null | undefined): string | null {
    return code ? `${"*".repeat(Math.max(0, code.length - 4))}${code.slice(-4)}` : null;
}

function publicBuyer(buyer: SalesInvoiceBuyer) {
    const company = buyer.kind === "company";
    return {
        kind: buyer.kind ?? "person",
        first_name: buyer.first_name ?? null,
        last_name: buyer.last_name ?? null,
        phone_masked: maskedPhone(buyer.phone),
        national_code_masked: company ? null : maskedCode(buyer.national_code),
        company_name: company ? (buyer.company_name ?? null) : null,
        company_national_id: company ? (buyer.company_national_id ?? null) : null,
        economic_code: company ? (buyer.economic_code ?? null) : null,
        registration_number: company ? (buyer.registration_number ?? null) : null,
        postal_code: company ? (buyer.postal_code ?? null) : null,
    };
}

async function publicAddress(address: SalesInvoiceAddress | null, locale: string) {
    if (address === null) return null;
    const region =
        address.region_id === null ? null : await Region.query().where("id", address.region_id).preload("translations").first();
    return {
        recipient_name: address.recipient_name,
        recipient_phone_masked: maskedPhone(address.recipient_phone),
        country: address.country,
        region: region ? (pickTranslation(region.translations, locale)?.name ?? region.code) : address.region_text,
        city: address.city,
        address_line_1: address.address_line_1,
        address_line_2: address.address_line_2,
        postcode: address.postcode,
        plaque: address.plaque,
        unit: address.unit,
    };
}

/** The shop's enabled gateways that take an online payment, in the shop's order. */
async function onlinePaymentMethods(locale: string) {
    const gateways = await PaymentGateway.query()
        .where("tenant_id", String(currentTenantId()))
        .where("enabled", true)
        .orderBy("ordering", "asc")
        .orderBy("id", "asc");
    return gateways
        .filter(
            (gateway) =>
                paymentAdapterRegistry.has(gateway.code) &&
                paymentAdapterRegistry.implementationStatus(gateway.code) === "live" &&
                paymentAdapterRegistry.get(gateway.code).capabilities.redirect,
        )
        .map((gateway) => toStorefrontPaymentMethod(gateway, paymentAdapterRegistry.get(gateway.code), locale));
}

/** The support phone of the shop's published footer, else the one on its documents. */
async function shopPhone(sellerPhone: string | null, locale: string): Promise<string | null> {
    const tenant = await resolveTenantByRef(String(currentTenantId()));
    const manifest = manifestFor(tenant?.templateKey);
    const design = tenant && manifest ? await loadPublishedDesign(tenant.templateKey, manifest, locale, new Date()) : null;
    const contact = Object.values(design?.document.site?.zones ?? {})
        .flat()
        .find((section) => section.type.endsWith(".footer_contact"));
    const phones = Array.isArray(contact?.settings.phones) ? contact.settings.phones : [];
    const phone = phones.find((value): value is string => typeof value === "string" && value.trim() !== "");
    return phone ?? sellerPhone;
}

/** The product page of each product row, while the product is published. */
async function productSlugs(lines: readonly SalesInvoiceLine[], locale: string): Promise<Map<number, string>> {
    const ids = [...new Set(lines.flatMap((line) => (line.productId === null ? [] : [Number(line.productId)])))];
    if (ids.length === 0) return new Map();
    const products = await Product.query()
        .whereIn("id", ids)
        .where("status", "publish")
        .whereNull("deleted_at")
        .preload("translations");
    return new Map(
        products.flatMap((product) => {
            const slug = pickTranslation(product.translations, locale)?.slug;
            return slug ? [[Number(product.id), slug] as const] : [];
        }),
    );
}

/** `PublicSalesInvoice`. Writes nothing: a messenger building a preview reads this too. */
export async function publicSalesInvoice(invoice: SalesInvoice, locale: string) {
    const id = Number(invoice.id);
    const lines = await salesInvoiceLines(id);
    const payment = (await paymentStates([invoice])).get(id)!;
    const now = new Date();
    const state = displayState(
        { status: invoice.status, expiresAt: invoice.expiresAt?.toJSDate() ?? null },
        now,
        payment.paying,
        payment.settled,
    );
    const payable = invoice.status === "open" && !payment.settled;
    const warnings = payable ? await lineWarnings(lines.map(storedLineContent)) : [];
    const codes: ReadonlySet<string> = UNAVAILABLE_LINE_WARNINGS;
    const unavailable = new Set(warnings.flatMap((warning) => (codes.has(warning.code) ? [warning.line] : [])));
    const slugs = await productSlugs(lines, locale);
    const seller = invoice.seller;
    return {
        kind: invoice.kind,
        proforma_number: invoice.proformaNumber === null ? null : Number(invoice.proformaNumber),
        invoice_number: invoice.invoiceNumber === null ? null : Number(invoice.invoiceNumber),
        state,
        version: invoice.version,
        issued_at: invoice.sentAt?.toISO() ?? null,
        expires_at: invoice.expiresAt?.toISO() ?? null,
        paid_at: (invoice.paidAt ?? null)?.toISO() ?? null,
        cancelled_at: invoice.cancelledAt?.toISO() ?? null,
        server_time: now.toISOString(),
        currency: invoice.currency,
        currency_display: invoice.currencyDisplay,
        buyer: publicBuyer(invoice.buyer ?? {}),
        requires_address: invoice.requiresAddress,
        address: await publicAddress(invoice.address, locale),
        tax_enabled: invoice.taxEnabled,
        prices_include_tax: invoice.pricesIncludeTax,
        lines: lines.map((line, index) =>
            publicLine(line, { unavailable: unavailable.has(index), slug: slugs.get(Number(line.productId ?? 0)) ?? null }),
        ),
        shipping_title: invoice.shippingTitle,
        totals: totalsView(storedComputation(invoice, lines)),
        notes_customer: invoice.notesCustomer,
        seller: {
            name: seller?.name ?? null,
            national_id: seller?.national_id ?? null,
            economic_code: seller?.economic_code ?? null,
            registration_number: seller?.registration_number ?? null,
            postal_code: seller?.postal_code ?? null,
            address: seller?.address ?? null,
            phone: seller?.phone ?? null,
            footer_note: seller?.footer_note ?? null,
            show_logo: seller?.show_logo ?? true,
        },
        shop_contact: { phone: await shopPhone(seller?.phone ?? null, locale) },
        payment_methods: payable ? await onlinePaymentMethods(locale) : [],
        last_payment: payment.payment === null ? null : { status: payment.payment.status, reason: payment.payment.reason },
        order_number: state === "paid" ? (payment.order?.number ?? null) : null,
        /** The PDF route is slice S6's. */
        pdf_available: false,
    };
}

/**
 * `POST …/address`: the customer fills a missing delivery address, once (§2.4, §11). The version stays,
 * since nothing they pay for changed.
 */
export async function addSalesInvoiceAddress(
    ctx: HttpContext,
    token: string,
    payload: PublicSalesInvoiceAddressPayload,
): Promise<SalesInvoice> {
    const trx = currentTrx();
    const invoice = await salesInvoiceByToken(token, { forUpdate: true });
    const { settled } = (await paymentStates([invoice])).get(Number(invoice.id))!;
    const result = transition(ruleState(invoice, settled), { type: "add_address" }, new Date(), false);
    if (!result.ok) throw salesInvoiceError(result.error);
    /** A sale with no delivery has no address to give. */
    if (!invoice.requiresAddress) throw salesInvoiceError("E_SALES_INVOICE_ADDRESS_LOCKED");

    const text = (value: string | null | undefined) => value?.trim() || null;
    const country = (payload.country ?? "IR").toUpperCase();
    const phone = text(payload.phone);
    const checked = {
        ...payload,
        country,
        phone: phone === null ? null : (normalizeIranianMobile(phone) ?? toLatinDigits(phone)),
        postcode: payload.postcode ? toLatinDigits(payload.postcode).replace(/[\s-]/g, "") : null,
    };
    throwIfErrors(await validateAddressForCountry(checked), ctx.i18n);

    invoice.useTransaction(trx);
    invoice.address = {
        recipient_name: [text(payload.first_name), text(payload.last_name)].filter(Boolean).join(" "),
        recipient_phone: checked.phone,
        country,
        region_id: payload.region_id ?? null,
        region_text: text(payload.region_text),
        city: text(payload.city),
        address_line_1: payload.address_line_1.trim(),
        address_line_2: text(payload.address_line_2),
        postcode: checked.postcode,
        plaque: text(payload.plaque),
        unit: text(payload.unit),
        source: "customer",
    };
    await invoice.save();
    for (const type of result.effects.events) await writeEvent(invoice, type, CUSTOMER_WRITER, {}, trx);
    return invoice;
}

/** Fetchers the audience filter does not list: messenger and crawler previews of a shared link. */
const PREVIEW_UA =
    /telegrambot|facebookcatalog|embedly|vkshare|skypeuripreview|bale.?(?:bot|link|preview)|(?:link|url).?preview/i;

/** Whether the forwarded `User-Agent` is a person's browser. */
function readByPerson(userAgent: string | undefined): boolean {
    return userAgent !== undefined && !isBotUserAgent(userAgent) && !PREVIEW_UA.test(userAgent);
}

/** The counters move at most this often per document, so a page left polling is one view. */
const VIEW_THROTTLE_MINUTES = 5;

/**
 * `POST …/view`: the page was opened by a person (§2.4). One `viewed` event per version, and the
 * counters at most once per five minutes. A beacon that finds the document locked (the customer is
 * already paying) is dropped rather than made to wait for the PSP.
 */
export async function recordSalesInvoiceView(token: string, version: number, userAgent: string | undefined): Promise<void> {
    const found = await salesInvoiceByToken(token);
    if (!readByPerson(userAgent)) return;
    const trx = currentTrx();
    const id = Number(found.id);
    const locked = await trx.from("sales_invoices").where("id", id).forUpdate().skipLocked().select("id").first();
    if (!locked) return;

    const now = DateTime.utc();
    await trx
        .from("sales_invoices")
        .where("id", id)
        .where((query) => {
            query
                .whereNull("last_viewed_at")
                .orWhere("last_viewed_at", "<", now.minus({ minutes: VIEW_THROTTLE_MINUTES }).toJSDate());
        })
        .update({
            view_count: trx.raw("view_count + 1"),
            first_viewed_at: trx.raw("coalesce(first_viewed_at, ?)", [now.toJSDate()]),
            last_viewed_at: now.toJSDate(),
        });

    /** A page opened on an older version is about to reload onto this one, which then counts. */
    if (version !== found.version) return;
    const seen = await SalesInvoiceEvent.query()
        .where("invoice_id", id)
        .where("type", "viewed")
        .where("version", version)
        .first();
    if (!seen) await writeEvent(found, "viewed", CUSTOMER_WRITER, {}, trx);
}
