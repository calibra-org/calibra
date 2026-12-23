/**
 * Admin-side view types. The shapes mirror the API's commerce schema; the adapters in `./adapters`
 * turn every SDK response into one of these so page templates stay untouched whether they're
 * rendering against fixture data or the live AdonisJS API.
 *
 * `LocalizedString` stays as `Record<Locale, string>` deliberately. Read-only adapters fan the
 * string the API resolved (via `Accept-Language`) out to both keys; anything a form edits is built
 * from the row's own `translations` instead, so each language holds its own text and a save of one
 * language can't overwrite another (`docs/localized-content.md`).
 */

import type { Locale } from "@raayti/shared/i18n";

import type { OrderPaymentStatus } from "#/lib/payment-status";

/** Money amount in minor units (Rial). 1 Toman = 10 Rial. */
export type MoneyMinor = number;

export type LocalizedString = Record<Locale, string>;

export type ProductStatus = "draft" | "publish" | "private" | "pending";
export type ProductType = "simple" | "variable" | "grouped" | "external";
export type StockStatus = "instock" | "outofstock" | "onbackorder";
export type Backorders = "no" | "notify" | "yes";

/** One inventory row's editable settings, as the stock endpoint returns them. */
export interface ProductStockRow {
    manageStock: boolean;
    stockQuantity: number;
    stockStatus: StockStatus;
    backorders: Backorders;
    lowStockThreshold: number | null;
}

export type CatalogVisibility = "visible" | "catalog" | "search" | "hidden";

/** Kinds of product taxonomy that share the same chip + detail-sheet treatment. */
export type TaxonomyKind = "category" | "tag" | "brand";

/** A taxonomy term attached to a product, carried on the list row for linkable chips. */
export interface TaxonomyRef {
    id: number;
    name: string;
    slug: string;
}

/** One stored language of a product's text, as the admin list carries it (the translation columns a write merges). */
export interface ProductTranslation {
    locale: string;
    name: string;
    slug: string;
    description: string | null;
    short_description: string | null;
    purchase_note: string | null;
    external_button_text: string | null;
}

export interface AdminProduct {
    id: number;
    /** An untouched sample product of a new shop; the first real edit makes it the shop's own. */
    isSample?: boolean;
    sku: string;
    gtin: string | null;
    type: ProductType;
    status: ProductStatus;
    catalogVisibility: CatalogVisibility;
    /** The text the API resolved for the request's language (for display). */
    name: LocalizedString;
    slug: LocalizedString;
    /**
     * Every stored language's own text, when the read carries it (the admin list does). Quick edit
     * reads and resends the editing language's row from here, so a save never mixes languages.
     */
    translations?: ProductTranslation[];
    shortDescription: LocalizedString;
    regularPrice: MoneyMinor;
    salePrice: MoneyMinor | null;
    saleStartsAt: string | null;
    saleEndsAt: string | null;
    stockQuantity: number | null;
    stockStatus: StockStatus;
    manageStock: boolean;
    lowStock: boolean;
    /**
     * The product-level inventory row (`variation_id` null) that quick edit reads and writes, or
     * `null` when the product has none (unmanaged, or a variable product whose stock lives on its
     * variations).
     */
    stockRow: ProductStockRow | null;
    featured: boolean;
    /** Whether the requesting admin has starred this product (per-user favourite). */
    isFavorite: boolean;
    /** Full taxonomy refs (id + resolved name + slug) for the list's linkable chips. */
    categories: TaxonomyRef[];
    tags: TaxonomyRef[];
    brands: TaxonomyRef[];
    /** Flat id projections kept for the quick-edit + bulk-edit forms; derived from the refs. */
    categoryIds: number[];
    brandId: number | null;
    tagIds: number[];
    imageUrl: string | null;
    galleryImageUrls: string[];
    weightGrams: number | null;
    createdAt: string;
    updatedAt: string;
    deletedAt: string | null;
}

export interface AdminCategory {
    id: number;
    parentId: number | null;
    name: LocalizedString;
    slug: LocalizedString;
    productCount: number;
    imageMediaId: number | null;
    imageUrl: string | null;
    /**
     * The lucide icon (kebab-case) the storefront shows for the category, `null` for none (a
     * name-based default). Absent on reads that don't carry it (e.g. picker rows).
     */
    icon?: string | null;
    /** Stored sibling rank (`menu_order`). Absent on reads that don't carry it. */
    menuOrder?: number;
    /** Per-locale description. Absent on reads that don't carry translations (e.g. picker rows). */
    description?: LocalizedString;
}

export interface AdminTag {
    id: number;
    name: LocalizedString;
    slug: LocalizedString;
    productCount: number;
    /** Per-language description, from the translations. Absent on reads that don't carry them. */
    description?: LocalizedString;
}

export interface AdminBrand {
    id: number;
    name: LocalizedString;
    slug: LocalizedString;
    productCount: number;
    imageMediaId: number | null;
    logoUrl: string | null;
    /** Per-language description, from the translations. Absent on reads that don't carry them. */
    description?: LocalizedString;
}

export interface AdminAttribute {
    id: number;
    code: string;
    name: LocalizedString;
    termCount: number;
    orderBy: "menu_order" | "name" | "id";
    hasArchives: boolean;
}

export interface AdminAttributeTerm {
    id: number;
    attributeId: number;
    name: LocalizedString;
    slug: string;
    /** The swatch colour (`#rrggbb`) of a colour attribute's term; `null` / absent otherwise. */
    colorHex?: string | null;
    /** Per-language description, from the translations. Absent on reads that don't carry them. */
    description?: LocalizedString;
}

export type ReviewStatus = "pending" | "approved" | "spam" | "trash";

export interface AdminReview {
    id: number;
    productId: number;
    productName: LocalizedString;
    productSlug: LocalizedString;
    /** The product's featured image, when the lookup has one. */
    productImage: string | null;
    /** The shopper's customer account; `null` for a guest review. */
    customerId: number | null;
    reviewerName: string;
    reviewerEmail: string;
    rating: 1 | 2 | 3 | 4 | 5;
    body: string;
    status: ReviewStatus;
    verified: boolean;
    createdAt: string;
    /** Last change to the review (a moderation action, an edit); `null` when the API omits it. */
    updatedAt: string | null;
    /** The shop's public reply (`review.reply.body`), or `null` when there is none. */
    reply: string | null;
    /** When the reply was last written, when {@link reply} is non-null. */
    repliedAt: string | null;
    /**
     * The reply was written by an AI app and shoppers do not see it until a person publishes it
     * (`docs/mcp.md` §3.4, §7.7). Absent on rows built without the API's reply object.
     */
    replyDraft?: boolean;
    /** Optional headline the reviewer gave. */
    title: string | null;
    /** Strengths / weaknesses the reviewer listed. */
    pros: string[];
    cons: string[];
    /** "I recommend it" answer; `null` when not given. */
    recommended: boolean | null;
    /** Shoppers' "helpful" / "not helpful" votes (read-only; the storefront casts them). */
    likesCount: number;
    dislikesCount: number;
}

export type OrderStatus = "draft" | "pending" | "on_hold" | "processing" | "completed" | "cancelled" | "refunded" | "failed";

export interface AdminOrderAddress {
    firstName: string;
    lastName: string;
    company: string | null;
    addressLine1: string;
    addressLine2: string | null;
    city: string;
    provinceCode: string;
    /** Free-text region (province) name snapshotted on the address; `provinceCode` is only the region FK id. */
    regionText: string | null;
    postcode: string;
    /** Building number (پلاک), when the shopper gave one. */
    plaque: string | null;
    /** Unit / apartment (واحد), when the shopper gave one. */
    unit: string | null;
    country: string;
    phone: string;
    nationalId: string | null;
}

/**
 * The delivery time slot booked at checkout: a Tehran calendar day (`YYYY-MM-DD`) and a wall-clock
 * window (`HH:MM`), with the surcharge already included in the shipping total.
 */
export interface AdminOrderDeliverySlot {
    date: string;
    startsAt: string;
    endsAt: string;
    surcharge: MoneyMinor;
}

export interface AdminOrderLineItem {
    id: number;
    productId: number;
    name: LocalizedString;
    sku: string;
    quantity: number;
    unitPrice: MoneyMinor;
    subtotal: MoneyMinor;
    taxTotal: MoneyMinor;
    total: MoneyMinor;
    imageUrl: string | null;
    /** Variant attributes snapshotted on the line (`{ color: "red" }`), string values only. */
    attributes: Record<string, string>;
    /** «مشکی / ۱۲۸GB»: the variation's term names (`variant_label`); `null` for a simple product. */
    variantLabel: string | null;
}

/** Who did something on a record: a shop owner, the shopper, or the system (`docs/detail-pages.md` §1.9). */
export interface RecordActor {
    kind: "user" | "customer" | "system";
    id: number | null;
    name: string | null;
}

export interface AdminOrderStatusHistoryEntry {
    id: number;
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    occurredAt: string;
    changedBy: string | null;
    /** Who made the change; a system row when the API predates actors. */
    actor: RecordActor;
    /** A stable reason code (`payment.cod.received`) or the owner's typed reason. */
    reason: string | null;
}

export interface AdminOrderNote {
    id: number;
    body: string;
    visibility: "internal" | "customer";
    authorName: string;
    createdAt: string;
}

export interface AdminOrderShippingLine {
    id: number;
    /** The shipping method's code (`tipax`, `post_pishtaz`, …); keys the method catalog and its carrier logo. */
    methodCode: string | null;
    methodTitle: LocalizedString;
    total: MoneyMinor;
}

export interface AdminOrderCouponLine {
    id: number;
    code: string;
    discount: MoneyMinor;
}

export interface AdminOrderTaxLine {
    id: number;
    label: LocalizedString;
    rate: number;
    total: MoneyMinor;
}

export interface AdminOrderFeeLine {
    id: number;
    name: string;
    total: MoneyMinor;
    totalTax: MoneyMinor;
    taxable: boolean;
    taxClassId: number | null;
}

export type AdminOrderSource = "web" | "admin" | "api" | "import" | "checkout-block" | "checkout" | null;

export type OrderRiskFlag = "high_value" | "shipping_mismatch" | "failed_payment" | (string & {});

export type OrderCreatedVia = "checkout" | "admin" | "api" | "import" | "sales_invoice" | "sample" | (string & {});

export interface AdminOrderShippingInfo {
    trackingNumber: string | null;
    trackingUrl: string | null;
    carrier: string | null;
    shippedAt: string | null;
}

/** The customer linked to an order (`null` on a guest checkout). */
export interface AdminOrderCustomer {
    id: number;
    firstName: string;
    lastName: string;
    phone: string | null;
    email: string | null;
    hasAccount: boolean;
}

export interface AdminOrder {
    id: number;
    /** A sample order of a new shop: there to look at, every change is refused (409 `E_SAMPLE_ORDER`). */
    isSample?: boolean;
    orderNumber: number;
    orderKey: string;
    status: OrderStatus;
    customerId: number | null;
    /** True only for a guest checkout (`customer_id IS NULL`). Use `resolveCustomerDisplay` for the label. */
    isGuest: boolean;
    customer: AdminOrderCustomer | null;
    /** Recipient name from the order's billing (else shipping) address; empty when none. */
    customerName: string;
    billingEmail: string;
    currency: "IRR";
    currencyDisplay: "IRR" | "IRT";
    grandTotal: MoneyMinor;
    itemsTotal: MoneyMinor;
    shippingTotal: MoneyMinor;
    discountTotal: MoneyMinor;
    taxTotal: MoneyMinor;
    feesTotal: MoneyMinor;
    paymentMethodTitle: LocalizedString;
    /** Gateway code snapshotted at checkout (`zarinpal`, `cod`, …); keys `<ProviderLogo>`. */
    paymentMethodCode: string | null;
    createdAt: string;
    updatedAt: string | null;
    paidAt: string | null;
    /** Server-computed money state; the only source for "paid" (never the payment attempts). */
    paymentStatus: OrderPaymentStatus;
    /** Sum of the order's refunds. */
    refundedTotal: MoneyMinor;
    completedAt: string | null;
    createdVia: OrderCreatedVia;
    source: AdminOrderSource;
    ipAddress: string | null;
    userAgent: string | null;
    referrer: string | null;
    isLocked: boolean;
    unlockOverride: boolean;
    meta: Record<string, string>;
    metaVisible: Record<string, string>;
    metaHidden: Record<string, string>;
    itemCount: number;
    couponCodes: string[];
    riskFlags: OrderRiskFlag[];
    /** The booked delivery slot, or `null` when the order's shipping method has no time slots. */
    deliverySlot: AdminOrderDeliverySlot | null;
    billingAddress: AdminOrderAddress;
    shippingAddress: AdminOrderAddress;
    lineItems: AdminOrderLineItem[];
    shippingLines: AdminOrderShippingLine[];
    feeLines: AdminOrderFeeLine[];
    couponLines: AdminOrderCouponLine[];
    taxLines: AdminOrderTaxLine[];
    history: AdminOrderStatusHistoryEntry[];
    notes: AdminOrderNote[];
    shippingInfo: AdminOrderShippingInfo | null;
    /** What the customer wrote at checkout; `null` when nothing. */
    customerNote: string | null;
    /** The offline payment the shop confirmed by hand (reference + when the money arrived). */
    manualPayment: { reference: string | null; paidAt: string | null; recordedAt: string | null } | null;
    /** The sales invoice this order was paid through (`docs/invoices.md` §4.7); absent for every other order. */
    salesInvoice?: { id: number; kind: "invoice" | "proforma"; number: number | null } | null;
}

export interface AdminCustomerAddress {
    id: number;
    kind: "billing" | "shipping" | "both";
    label: string;
    /** The address book's label chip (`home` / `work` / `other`), when the shopper picked one. */
    labelKind: "home" | "work" | "other" | null;
    firstName: string;
    lastName: string;
    company: string | null;
    addressLine1: string;
    addressLine2: string | null;
    city: string;
    provinceCode: string;
    /** Free-text province name, when the address carries one. */
    regionText: string | null;
    postcode: string;
    plaque: string | null;
    unit: string | null;
    country: string;
    phone: string;
    isDefault: boolean;
}

export interface AdminCustomerDownload {
    id: number;
    productName: LocalizedString;
    orderNumber: number;
    grantedAt: string;
    expiresAt: string | null;
    downloadLimit: number | null;
    downloadsUsed: number;
}

export type AdminCustomerStatus = "active" | "suspended" | "deleted";

export interface AdminCustomerMarketingPrefs {
    emailOptIn: boolean;
    emailOptInAt: string | null;
    emailOptInSource: string | null;
    smsOptIn: boolean;
    smsOptInAt: string | null;
    smsOptInSource: string | null;
    phoneCallOptIn: boolean;
    phoneCallOptInAt: string | null;
    phoneCallOptInSource: string | null;
    updatedAt: string | null;
}

export interface AdminCustomer {
    id: number;
    /** A sample customer nobody edited yet. */
    isSample?: boolean;
    userId: number | null;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    nationalId: string | null;
    companyName: string | null;
    isPayingCustomer: boolean;
    status: AdminCustomerStatus;
    hasAccount: boolean;
    /** Driven from the linked auth user (`User.emailVerifiedAt`); proxied here for the list page status pill. */
    emailVerified: boolean;
    /** ISO-3166-1 alpha-2 home country (`customers.country_default`), uppercase; `null` when the API omits it. */
    countryDefault: string | null;
    /** Free-text marketing attribution (`instagram`, `organic`, …) — not a location. */
    acquisitionChannel: string | null;
    lastSeenAt: string | null;
    tags: string[];
    /** The same tags with their ids (detail only; empty on the list), so one can be detached. */
    tagItems: { id: number; name: string }[];
    /** Lifetime metrics from the stats aggregate query. Zero when no orders. */
    ordersCount: number;
    totalSpent: MoneyMinor;
    averageOrderValue: MoneyMinor;
    lastOrderAt: string | null;
    firstOrderAt: string | null;
    daysSinceLastOrder: number | null;
    addressesCount: number;
    notesCount: number;
    createdAt: string;
    addresses: AdminCustomerAddress[];
    downloads: AdminCustomerDownload[];
    marketingPrefs?: AdminCustomerMarketingPrefs;
}

export interface AdminCustomerInsights {
    total: number;
    totalDelta30d: number;
    avgOrderCount: number;
    avgOrderCountDelta30d: number;
    avgLifetimeSpend: MoneyMinor;
    avgLifetimeSpendDelta30dPct: number;
    avgOrderValue: MoneyMinor;
    avgOrderValueDelta30dPct: number;
    pctWithAccount: number;
    sparklines: {
        total: number[];
        spend: number[];
    };
    generatedAt: string;
}

export interface AdminCustomerCounts {
    all: number;
    accountHolders: number;
    guest: number;
    bigSpenders: number;
    new30d: number;
    inactive180d: number;
    noAddress: number;
    trashed: number;
    summary: {
        avgOrderCount: number;
        avgLifetimeSpend: MoneyMinor;
        avgAov: MoneyMinor;
        pctWithAccount: number;
    };
}

export interface AdminCustomerStatsDetail {
    lifetimeOrderCount: number;
    lifetimeSpend: MoneyMinor;
    averageOrderValue: MoneyMinor;
    lastOrderAt: string | null;
    firstOrderAt: string | null;
    daysSinceLastOrder: number | null;
    monthlySpendSeries: { month: string; amount: MoneyMinor }[];
    favoriteProductId: number | null;
}

export interface AdminCustomerNote {
    id: number;
    customerId: number;
    body: string;
    authorId: number | null;
    authorEmail: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface AdminCustomerTagRow {
    id: number;
    name: string;
    createdAt: string | null;
}

export interface AdminCustomerSegment {
    id: number;
    name: string;
    filters: Record<string, unknown>;
    isPinned: boolean;
    createdAt: string | null;
    updatedAt: string | null;
    lastUsedAt: string | null;
}

export interface AdminCustomerStatusHistory {
    id: number;
    fromStatus: AdminCustomerStatus | null;
    toStatus: AdminCustomerStatus;
    reason: string | null;
    actorEmail: string | null;
    occurredAt: string;
}

export interface AdminCustomerMarketingHistory {
    id: number;
    channel: "email" | "sms" | "phone";
    optedIn: boolean;
    source: string | null;
    actorEmail: string | null;
    occurredAt: string;
}

export interface AdminCustomerTimelineEntry {
    kind: "order" | "note" | "status" | "marketing" | "impersonation";
    occurredAt: string;
    payload: Record<string, unknown>;
    actor: { id: string; email: string } | null;
}

export type CouponDiscountType = "percent" | "fixed_cart" | "fixed_product" | "free_shipping";

export interface AdminCoupon {
    id: number;
    code: string;
    discountType: CouponDiscountType;
    amountMinor: MoneyMinor | null;
    amountPercent: number | null;
    /** The description to show, in each interface language (with fallbacks). */
    description: LocalizedString;
    /**
     * The descriptions exactly as stored, keyed by language (only languages that have one). The
     * editor and duplicate resend these, because a coupon write replaces its whole translation set.
     */
    storedDescriptions: Record<string, string>;
    startsAt: string | null;
    expiresAt: string | null;
    individualUse: boolean;
    excludeSaleItems: boolean;
    minimumAmount: MoneyMinor | null;
    maximumAmount: MoneyMinor | null;
    usageLimitGlobal: number | null;
    usageLimitPerUser: number | null;
    limitUsageToXItems: number | null;
    freeShipping: boolean;
    status: "active" | "disabled";
    usageCount: number;
    recentRedemptions7d: number;
    productConstraints: { include: number[]; exclude: number[] };
    categoryConstraints: { include: number[]; exclude: number[] };
    brandConstraints: { include: number[]; exclude: number[] };
    emailRestrictions: string[];
    productConstraintsCount: number;
    categoryConstraintsCount: number;
    brandConstraintsCount: number;
    emailRestrictionsCount: number;
    deletedAt: string | null;
    createdAt: string | null;
    /** Detail view only: the newest redemption. */
    lastRedeemedAt: string | null;
    /** Detail view only: discount given across every redemption, BASE-minor. */
    discountTotalMinor: MoneyMinor | null;
    /** Detail view only: grand total of the redeeming orders that were not cancelled, BASE-minor. */
    revenueMinor: MoneyMinor | null;
}

export interface AdminCouponCounts {
    all: number;
    active: number;
    disabled: number;
    expired: number;
    scheduled: number;
    used: number;
    trashed: number;
    expiringSoon: number;
}

export type CouponTabKey = "any" | "active" | "disabled" | "expired" | "scheduled" | "used" | "trashed";

export type PaymentGatewayCode = "zarinpal" | "idpay" | "nextpay" | "payir" | "zibal" | "mock" | "cod" | "bank_transfer";

/** One provider-declared settings field (mirrors the API's `PaymentProviderSettingField`). */
export interface PaymentSettingField {
    key: string;
    type: "text" | "secret" | "url" | "boolean" | "number" | "select";
    label: LocalizedString;
    help: LocalizedString | null;
    required: boolean;
    default: string | number | boolean | null;
    options: { value: string; label: LocalizedString }[] | null;
}

export type PaymentGatewayImplementationStatus = "stub" | "live";

export interface AdminPaymentGateway {
    id: number;
    code: PaymentGatewayCode;
    title: LocalizedString;
    description: LocalizedString;
    enabled: boolean;
    ordering: number;
    supportsRefunds: boolean;
    /**
     * `"stub"` rows are recognised by the platform but every PSP lifecycle method throws
     * `E_GATEWAY_NOT_IMPLEMENTED`. The admin UI surfaces a badge and disables the enable
     * toggle on these rows; the storefront refuses to submit against them.
     */
    implementationStatus: PaymentGatewayImplementationStatus;
    /** Test-only provider (the mock PSP) — the API never lists it in production. */
    devOnly: boolean;
    /** Provider-declared settings form; empty for gateways that don't declare one. */
    settingsSchema: PaymentSettingField[];
    settings: Record<string, string>;
    /** The address the PSP calls back for this gateway (pasted into the provider's panel); `null` from an older API. */
    callbackUrl: string | null;
    /** Offline methods (COD, bank transfer) never redirect, so they have no callback to configure. */
    offline: boolean;
}

export interface SalesReport {
    totalRevenue: MoneyMinor;
    netRevenue: MoneyMinor;
    refundedAmount: MoneyMinor;
    averageOrderValue: MoneyMinor;
    orderCount: number;
    series: { date: string; revenue: MoneyMinor; orders: number; refunded: MoneyMinor }[];
}

/**
 * Coarse media kind, mirroring the API. `image` covers anything with an `image/*` MIME; everything
 * else lives under `file` and is further classified by inspecting the MIME string client-side
 * (see {@link "#/components/media-library/types".classifyMediaType}).
 */
export type AdminMediaKind = "image" | "file";

/** A generated resized rendition of an image (server-side, via the Media settings presets). */
export interface AdminMediaVariant {
    url: string;
    width: number;
    height: number;
}

export type AdminMediaVariantName = "thumbnail" | "medium" | "large";

/** Variants keyed by preset name; absent for non-image / SVG / legacy rows. */
export type AdminMediaVariants = Partial<Record<AdminMediaVariantName, AdminMediaVariant>>;

export interface AdminMedia {
    id: number;
    kind: AdminMediaKind;
    url: string;
    filename: string;
    title: string | null;
    alt: string | null;
    caption: string | null;
    description: string | null;
    mime: string | null;
    width: number | null;
    height: number | null;
    variants: AdminMediaVariants | null;
    sizeBytes: number | null;
    uploadedByUserId: number | null;
    /** Who uploaded it, by name: only on the single-row read (`GET media/:id`); `undefined` on list rows. */
    uploadedBy?: { id: number; name: string | null } | null;
    /** How many places use the file (list and single-row reads); `0` is an unused file. */
    usageCount?: number;
    /** The library folder the file is filed in (`null` = unfiled; `undefined` on older payloads). */
    folderId?: number | null;
    createdAt: string | null;
    updatedAt: string | null;
}

export interface Paginated<T> {
    data: T[];
    meta: { page: number; limit: number; total: number; lastPage: number };
}

/**
 * Regional insights — one country-mode row per ISO-3166-2:IR province. `revenueMinor` is a
 * `number` (Rial minor units); the wire format ships a numeric string for BIGINT safety and
 * the adapter converts via `Number()`. Iran's gross dashboard revenue fits comfortably below
 * `2^53` so the precision tradeoff is fine for the heatmap.
 */
export interface AdminRegionalProvinceRow {
    regionId: number;
    code: string;
    name: LocalizedString;
    ordersCount: number;
    revenueMinor: MoneyMinor;
    customersCount: number;
}

/** Country-mode envelope: 31 province rows plus a totals + range summary. */
export interface AdminRegionalCountry {
    rows: AdminRegionalProvinceRow[];
    totals: { ordersCount: number; revenueMinor: MoneyMinor; customersCount: number };
    range: { from: string; to: string };
}

/**
 * One county (شهرستان) row inside a province-mode response. Counties are rolled up from the
 * order-address city snapshot via sajaddp's city→county lookup so this list aligns 1:1 with
 * the polygons drawn on the province SVG. `matched: false` rows carry raw snapshot text that
 * didn't resolve to any sajaddp county — kept visible for data-hygiene visibility.
 */
export interface AdminRegionalCounty {
    name: { fa: string; en: string | null };
    ordersCount: number;
    revenueMinor: MoneyMinor;
    customersCount: number;
    matched: boolean;
}

/** Province-mode envelope with totals, top products, and top counties. */
export interface AdminRegionalProvinceDetail {
    regionId: number;
    code: string;
    name: LocalizedString;
    ordersCount: number;
    revenueMinor: MoneyMinor;
    customersCount: number;
    topProducts: Array<{
        productId: number;
        name: string;
        sku: string | null;
        units: number;
        revenueMinor: MoneyMinor;
        imageUrl: string | null;
    }>;
    counties: AdminRegionalCounty[];
    range: { from: string; to: string };
}
