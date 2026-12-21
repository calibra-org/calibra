/**
 * Sales invoices' pure rules (`docs/invoices.md` §2.2): the vocabulary, the derived display state and
 * the transition table. No database and no clock of its own (callers pass `now` and whether a payment
 * is live), so every rule is unit-tested as a decision table (`tests/unit/sales_invoices/invoice_rules.spec.ts`).
 * The services turn a refusal into the HTTP error with its translated message.
 */

/** The document type: an offer (پیش‌فاکتور) or an invoice (فاکتور). A paid proforma becomes an invoice. */
export const SALES_INVOICE_KINDS = ["proforma", "invoice"] as const;
export type SalesInvoiceKind = (typeof SALES_INVOICE_KINDS)[number];

/** Stored statuses: only what needs a write. Expiry and "paying" are derived ({@link displayState}). */
export const SALES_INVOICE_STATUSES = ["draft", "open", "paid", "cancelled"] as const;
export type SalesInvoiceStatus = (typeof SALES_INVOICE_STATUSES)[number];

/** What people see: the stored status plus the time- and payment-derived states. */
export const SALES_INVOICE_STATES = ["draft", "open", "paying", "expired", "paid", "cancelled"] as const;
export type SalesInvoiceState = (typeof SALES_INVOICE_STATES)[number];

/** How a discount is expressed (document and row). Mirrors `@raayti/invoicing`. */
export const SALES_INVOICE_DISCOUNT_KINDS = ["none", "percent", "fixed"] as const;

/** `none` (services, no address), a typed `amount`, or one of the shop's shipping `method`s. */
export const SALES_INVOICE_SHIPPING_MODES = ["none", "amount", "method"] as const;
export type SalesInvoiceShippingMode = (typeof SALES_INVOICE_SHIPPING_MODES)[number];

/** A catalog row or a free custom row. */
export const SALES_INVOICE_LINE_KINDS = ["product", "custom"] as const;
export type SalesInvoiceLineKind = (typeof SALES_INVOICE_LINE_KINDS)[number];

/** The buyer is a person or a company (company legal fields only for the latter). */
export const SALES_INVOICE_BUYER_KINDS = ["person", "company"] as const;
export type SalesInvoiceBuyerKind = (typeof SALES_INVOICE_BUYER_KINDS)[number];

/** Where the document was made: the dashboard or an AI app over MCP (drafts only). */
export const SALES_INVOICE_CREATED_VIA = ["admin", "mcp"] as const;
export type SalesInvoiceCreatedVia = (typeof SALES_INVOICE_CREATED_VIA)[number];

/** Who caused a history event. */
export const SALES_INVOICE_ACTOR_KINDS = ["member", "customer", "system", "ai"] as const;
export type SalesInvoiceActorKind = (typeof SALES_INVOICE_ACTOR_KINDS)[number];

/** `sales_invoice_events.type`. Expiry and SMS delivery are not events (§2.1). */
export const SALES_INVOICE_EVENT_TYPES = [
    "created",
    "updated",
    "kind_changed",
    "sent",
    "resent",
    "viewed",
    "address_added",
    "pay_started",
    "pay_failed",
    "pay_blocked_stock",
    "paid",
    "converted",
    "renewed",
    "link_rotated",
    "reminder_sent",
    "cancelled",
    "duplicated_from",
] as const;
export type SalesInvoiceEventType = (typeof SALES_INVOICE_EVENT_TYPES)[number];

/** `orders.created_via` of an order made from a document (§2.1, §4.2). */
export const SALES_INVOICE_ORDER_SOURCE = "sales_invoice";

/** `order_coupon_lines.kind` of the document discount on its order (§4.3). */
export const MANUAL_DISCOUNT_LINE_KIND = "manual";

/** Every refusal the transition table answers, with its HTTP status. */
export const SALES_INVOICE_RULE_ERRORS = {
    /** A paid or cancelled document cannot change (money changes go through the order's refund). */
    E_SALES_INVOICE_LOCKED: 409,
    /** A payment attempt is live: no edit, cancel, renew, rotate or resend until it settles. */
    E_SALES_INVOICE_PAYMENT_IN_PROGRESS: 409,
    /** The document type is fixed once sent. */
    E_SALES_INVOICE_KIND_LOCKED: 409,
    /** Someone saved a newer version since the editor loaded it. */
    E_SALES_INVOICE_VERSION_CONFLICT: 409,
    /** Only drafts are deleted; a sent document is cancelled. */
    E_SALES_INVOICE_NOT_DRAFT: 409,
    /** Sending needs a draft, or an open document that has not expired (renew an expired one). */
    E_SALES_INVOICE_NOT_SENDABLE: 409,
    /** Renew, rotate and cancel need a sent (open) document. */
    E_SALES_INVOICE_NOT_OPEN: 409,
    /** «بررسی پرداخت» needs a live payment attempt. */
    E_SALES_INVOICE_NOT_PAYING: 409,
    /** Send refusals: no rows, a zero total, no valid buyer mobile, an unavailable product row. */
    E_SALES_INVOICE_EMPTY: 422,
    E_SALES_INVOICE_TOTAL_ZERO: 422,
    E_SALES_INVOICE_PHONE_REQUIRED: 422,
    E_SALES_INVOICE_LINE_UNAVAILABLE: 422,
    /** Public pay and address refusals (§4.4 step 3, §5.2). */
    E_SALES_INVOICE_PAID: 409,
    E_SALES_INVOICE_NOT_PAYABLE: 409,
    E_SALES_INVOICE_EXPIRED: 410,
    E_SALES_INVOICE_CHANGED: 409,
    E_SALES_INVOICE_ADDRESS_REQUIRED: 422,
    E_SALES_INVOICE_ADDRESS_LOCKED: 409,
    /** Another device's payment attempt is live (§4.5). */
    E_SALES_INVOICE_PAYMENT_PENDING: 409,
} as const;
export type SalesInvoiceRuleError = keyof typeof SALES_INVOICE_RULE_ERRORS;

/** What the rules read of a document. */
export interface InvoiceRuleState {
    status: SalesInvoiceStatus;
    kind: SalesInvoiceKind;
    version: number;
    expiresAt: Date | null;
    proformaNumber: number | null;
    invoiceNumber: number | null;
    requiresAddress: boolean;
    hasAddress: boolean;
    /** Still `open`, but its order is already paid: locked like a paid document (§4.6). */
    settled?: boolean;
}

/** What a send needs to know about the content (checked for a first send only). */
export interface SendReadiness {
    lineCount: number;
    grandTotal: number;
    /** The buyer phone normalises to a valid Iranian mobile. */
    hasValidPhone: boolean;
    /** Product rows that are unavailable (§2.1), not counting custom rows. */
    unavailableLines: number;
}

/** One request against a document. `create` and `duplicate` make a new row. */
export type InvoiceAction =
    | { type: "save"; contentChanged: boolean; kind: SalesInvoiceKind; expectedVersion?: number | null }
    | { type: "send"; readiness: SendReadiness }
    | { type: "delete" }
    | { type: "renew" }
    | { type: "rotate_link" }
    | { type: "cancel" }
    | { type: "check_payment" }
    | { type: "add_address" }
    | {
          type: "pay_start";
          expectedVersion: number;
          grandTotal: number;
          /** The live attempt (when paying) was started with this request's idempotency key. */
          sameKeyAsLiveAttempt: boolean;
      }
    | { type: "payment_verified" }
    | { type: "duplicate" };

/** What a permitted action does. The service applies each flag; nothing here writes. */
export interface InvoiceEffects {
    /** Status after the action. */
    to: SalesInvoiceStatus;
    /** Whether anything is written at all (`false`: a same-content save, a repeat paid callback). */
    changed: boolean;
    bumpVersion: boolean;
    /** `kind` after the action (a paid proforma becomes an invoice). */
    kind: SalesInvoiceKind;
    allocateProformaNumber: boolean;
    allocateInvoiceNumber: boolean;
    /** Find or create the customer from the buyer phone (§5.1). */
    resolveCustomer: boolean;
    mintToken: boolean;
    /** `expires_at = now + validity_hours`, `window_started_at = now`, `reminder_sent_at = NULL`. */
    startWindow: boolean;
    /** Copy the invoice settings' seller block onto the document. */
    snapshotSeller: boolean;
    /** Stop refreshing the seller block (paid). */
    freezeSeller: boolean;
    clearPayLock: boolean;
    /** Answer the live attempt's redirect again instead of starting a payment (same key, §4.4 step 4). */
    replayAttempt: boolean;
    /** Events to write, in order. */
    events: SalesInvoiceEventType[];
}

export type TransitionResult = { ok: true; effects: InvoiceEffects } | { ok: false; error: SalesInvoiceRuleError };

/** Whether the validity window has passed. A document with no expiry (draft) never expires. */
export function isExpired(expiresAt: Date | null, now: Date): boolean {
    return expiresAt !== null && expiresAt.getTime() <= now.getTime();
}

/**
 * The state people see (§2.2). `paying` comes from the payment data (the linked order is pending
 * and its latest attempt is `initiated` or `awaiting_callback`), never from a timer, and wins over
 * expiry: a customer who clicked pay in time is still paying. `settled` (the order is paid, the
 * document not marked yet) reads as paid.
 */
export function displayState(
    invoice: { status: SalesInvoiceStatus; expiresAt: Date | null },
    now: Date,
    paying: boolean,
    settled = false,
): SalesInvoiceState {
    if (invoice.status !== "open") return invoice.status;
    if (settled) return "paid";
    if (paying) return "paying";
    return isExpired(invoice.expiresAt, now) ? "expired" : "open";
}

/** The effects of creating a document (§2.2 "(none) → create"). */
export function createEffects(kind: SalesInvoiceKind): InvoiceEffects {
    return { ...effects("draft", kind), changed: true, allocateProformaNumber: kind === "proforma", events: ["created"] };
}

/**
 * The transition table (§2.2). `paying` is the derived payment state of an open document; the
 * service computes it from the linked order's latest attempt before calling.
 */
export function transition(invoice: InvoiceRuleState, action: InvoiceAction, now: Date, paying: boolean): TransitionResult {
    const { status } = invoice;
    if (status === "open" && invoice.settled) {
        const refusal = settledRefusal(action);
        if (refusal) return refuse(refusal);
    }
    switch (action.type) {
        case "delete":
            return status === "draft"
                ? allow({ ...effects("draft", invoice.kind), changed: true })
                : refuse("E_SALES_INVOICE_NOT_DRAFT");
        case "duplicate":
            return allow({ ...effects("draft", invoice.kind), changed: true, events: ["duplicated_from"] });
        case "pay_start":
            return payStart(invoice, action, now, paying);
        case "add_address":
            return addAddress(invoice, now);
        case "payment_verified":
            return paymentVerified(invoice);
        case "send":
            return send(invoice, action.readiness, now, paying);
        default:
            break;
    }

    if (status === "paid" || status === "cancelled") return refuse("E_SALES_INVOICE_LOCKED");

    switch (action.type) {
        case "save":
            return save(invoice, action, paying);
        case "renew":
            return openOnly(invoice, paying, { startWindow: true, events: ["renewed"] });
        case "rotate_link":
            return openOnly(invoice, paying, { mintToken: true, events: ["link_rotated"] });
        case "cancel":
            return openOnly(invoice, paying, { to: "cancelled", clearPayLock: true, events: ["cancelled"] });
        case "check_payment":
            return status === "open" && paying ? allow(effects("open", invoice.kind)) : refuse("E_SALES_INVOICE_NOT_PAYING");
        default:
            return assertNever(action);
    }
}

/**
 * What an open document whose order is already paid refuses: everything a paid one does. Without it a
 * member could cancel a paid document before the listener marks it, and `payment_verified` could then
 * never number it. `payment_verified` itself, delete and duplicate go on to their own rules.
 */
function settledRefusal(action: InvoiceAction): SalesInvoiceRuleError | null {
    switch (action.type) {
        case "payment_verified":
        case "delete":
        case "duplicate":
            return null;
        case "pay_start":
            return "E_SALES_INVOICE_PAID";
        case "add_address":
            return "E_SALES_INVOICE_NOT_PAYABLE";
        default:
            return "E_SALES_INVOICE_LOCKED";
    }
}

function save(invoice: InvoiceRuleState, action: Extract<InvoiceAction, { type: "save" }>, paying: boolean): TransitionResult {
    if (invoice.status === "draft") {
        if (action.kind === invoice.kind) {
            return allow({ ...effects("draft", invoice.kind), changed: action.contentChanged, resolveCustomer: true });
        }
        return allow({
            ...effects("draft", action.kind),
            changed: true,
            resolveCustomer: true,
            allocateProformaNumber: action.kind === "proforma" && invoice.proformaNumber === null,
            events: ["kind_changed"],
        });
    }
    if (paying) return refuse("E_SALES_INVOICE_PAYMENT_IN_PROGRESS");
    if (action.kind !== invoice.kind) return refuse("E_SALES_INVOICE_KIND_LOCKED");
    if (action.expectedVersion !== undefined && action.expectedVersion !== null && action.expectedVersion !== invoice.version) {
        return refuse("E_SALES_INVOICE_VERSION_CONFLICT");
    }
    if (!action.contentChanged) return allow(effects("open", invoice.kind));
    return allow({
        ...effects("open", invoice.kind),
        changed: true,
        bumpVersion: true,
        resolveCustomer: true,
        snapshotSeller: true,
        events: ["updated"],
    });
}

function send(invoice: InvoiceRuleState, readiness: SendReadiness, now: Date, paying: boolean): TransitionResult {
    if (invoice.status === "draft") {
        const blocker = sendBlocker(readiness);
        if (blocker) return refuse(blocker);
        return allow({
            ...effects("open", invoice.kind),
            changed: true,
            resolveCustomer: true,
            mintToken: true,
            startWindow: true,
            snapshotSeller: true,
            allocateInvoiceNumber: invoice.kind === "invoice" && invoice.invoiceNumber === null,
            events: ["sent"],
        });
    }
    if (invoice.status !== "open" || isExpired(invoice.expiresAt, now)) return refuse("E_SALES_INVOICE_NOT_SENDABLE");
    if (paying) return refuse("E_SALES_INVOICE_PAYMENT_IN_PROGRESS");
    return allow({ ...effects("open", invoice.kind), changed: true, snapshotSeller: true, events: ["resent"] });
}

/** The first refusal a first send would hit, in the order the editor explains them (§6.3). */
export function sendBlocker(readiness: SendReadiness): SalesInvoiceRuleError | null {
    if (!readiness.hasValidPhone) return "E_SALES_INVOICE_PHONE_REQUIRED";
    if (readiness.lineCount < 1) return "E_SALES_INVOICE_EMPTY";
    if (readiness.grandTotal <= 0) return "E_SALES_INVOICE_TOTAL_ZERO";
    if (readiness.unavailableLines > 0) return "E_SALES_INVOICE_LINE_UNAVAILABLE";
    return null;
}

function openOnly(invoice: InvoiceRuleState, paying: boolean, extra: Partial<InvoiceEffects>): TransitionResult {
    if (invoice.status !== "open") return refuse("E_SALES_INVOICE_NOT_OPEN");
    if (paying) return refuse("E_SALES_INVOICE_PAYMENT_IN_PROGRESS");
    return allow({ ...effects("open", invoice.kind), changed: true, ...extra });
}

/** The pay click's refusals in the order of §4.4 steps 3 and 4 (stock is checked by the service). */
function payStart(
    invoice: InvoiceRuleState,
    action: Extract<InvoiceAction, { type: "pay_start" }>,
    now: Date,
    paying: boolean,
): TransitionResult {
    if (invoice.status === "paid") return refuse("E_SALES_INVOICE_PAID");
    if (invoice.status !== "open") return refuse("E_SALES_INVOICE_NOT_PAYABLE");
    if (paying) {
        return action.sameKeyAsLiveAttempt
            ? allow({ ...effects("open", invoice.kind), replayAttempt: true })
            : refuse("E_SALES_INVOICE_PAYMENT_PENDING");
    }
    if (isExpired(invoice.expiresAt, now)) return refuse("E_SALES_INVOICE_EXPIRED");
    if (action.expectedVersion !== invoice.version) return refuse("E_SALES_INVOICE_CHANGED");
    if (invoice.requiresAddress && !invoice.hasAddress) return refuse("E_SALES_INVOICE_ADDRESS_REQUIRED");
    if (action.grandTotal <= 0) return refuse("E_SALES_INVOICE_TOTAL_ZERO");
    return allow({ ...effects("open", invoice.kind), changed: true, events: ["pay_started"] });
}

/** The customer fills a missing address once, on an open, unexpired document; no version bump (§2.4). */
function addAddress(invoice: InvoiceRuleState, now: Date): TransitionResult {
    if (invoice.status !== "open" || isExpired(invoice.expiresAt, now)) return refuse("E_SALES_INVOICE_NOT_PAYABLE");
    if (invoice.hasAddress) return refuse("E_SALES_INVOICE_ADDRESS_LOCKED");
    return allow({ ...effects("open", invoice.kind), changed: true, events: ["address_added"] });
}

/**
 * The verified payment (§4.6). Idempotent: an already paid document is a no-op. A payment for a
 * draft or cancelled document cannot happen (cancel is refused while paying), so it is refused and
 * the caller reports it.
 */
function paymentVerified(invoice: InvoiceRuleState): TransitionResult {
    if (invoice.status === "paid") return allow(effects("paid", invoice.kind));
    if (invoice.status !== "open") return refuse("E_SALES_INVOICE_LOCKED");
    const converts = invoice.kind === "proforma";
    return allow({
        ...effects("paid", "invoice"),
        changed: true,
        allocateInvoiceNumber: invoice.invoiceNumber === null,
        freezeSeller: true,
        clearPayLock: true,
        events: converts ? ["paid", "converted"] : ["paid"],
    });
}

function effects(to: SalesInvoiceStatus, kind: SalesInvoiceKind): InvoiceEffects {
    return {
        to,
        changed: false,
        bumpVersion: false,
        kind,
        allocateProformaNumber: false,
        allocateInvoiceNumber: false,
        resolveCustomer: false,
        mintToken: false,
        startWindow: false,
        snapshotSeller: false,
        freezeSeller: false,
        clearPayLock: false,
        replayAttempt: false,
        events: [],
    };
}

function allow(result: InvoiceEffects): TransitionResult {
    return { ok: true, effects: result };
}

function refuse(error: SalesInvoiceRuleError): TransitionResult {
    return { ok: false, error };
}

function assertNever(value: never): never {
    throw new Error(`Unhandled sales invoice action: ${JSON.stringify(value)}`);
}
