/**
 * Channel contracts for outbound messaging. Everything provider-specific lives behind
 * {@link SmsProvider}; the engine (`messaging_service.ts`) owns normalisation, templates, retries,
 * idempotency, delivery tracking and rate limits, so adding a real gateway is: implement the HTTP
 * calls, register one line in `sms_registry.ts`, document its env/settings.
 */

export type MessageChannel = "sms" | "email";

/** Lifecycle of one delivery row. `suppressed` = deliberately not sent (mail disabled, rate limit, no contact). */
export type MessageStatus = "queued" | "sent" | "delivered" | "failed" | "suppressed";

export const MESSAGE_STATUSES: readonly MessageStatus[] = ["queued", "sent", "delivered", "failed", "suppressed"];

/** Every message kind the engine can render. Keep in sync with `templates.ts`. */
export type MessageType =
    | "otp"
    | "order_placed"
    | "order_paid"
    | "order_shipped"
    | "order_cancelled"
    | "order_refunded"
    | "password_reset"
    | "account_invite"
    | "owner_new_order"
    | "email_verification"
    | "return_requested"
    | "return_approved"
    | "return_rejected"
    | "product_back_in_stock"
    | "product_price_drop"
    | "account_welcome"
    | "sales_invoice_sent"
    | "sales_invoice_reminder";

export const MESSAGE_TYPES: readonly MessageType[] = [
    "otp",
    "order_placed",
    "order_paid",
    "order_shipped",
    "order_cancelled",
    "order_refunded",
    "password_reset",
    "account_invite",
    "owner_new_order",
    "email_verification",
    "return_requested",
    "return_approved",
    "return_rejected",
    "product_back_in_stock",
    "product_price_drop",
    "account_welcome",
    "sales_invoice_sent",
    "sales_invoice_reminder",
];

export function isMessageType(value: unknown): value is MessageType {
    return typeof value === "string" && (MESSAGE_TYPES as readonly string[]).includes(value);
}

/** A free-text SMS. `to` is always a normalised Iranian mobile in local form (`09xxxxxxxxx`). */
export interface SmsTextRequest {
    to: string;
    /** Sender line (per-tenant `sms.from_number`, else `SMS_FROM`, else the provider default). */
    from: string | null;
    text: string;
    /** Engine-generated id the provider may echo back (Kavenegar `localid`); helps dedupe on retry. */
    localId?: string;
}

/**
 * A pre-approved template send (Kavenegar "verify/lookup", SMS.ir "verify", Ghasedak "verification").
 * Iranian operators only deliver OTP-style traffic quickly through these, so the engine prefers
 * them whenever the provider supports templates and the shop configured a template name.
 */
export interface SmsTemplateRequest {
    to: string;
    /** Template name / id as registered in the provider panel. */
    template: string;
    /** Ordered template tokens (`%token`, `%token2`, … in Kavenegar terms). */
    tokens: string[];
    /** Fallback text — only used by providers that render templates locally (mock/log). */
    text?: string;
}

/** Provider acknowledgement for an accepted message. */
export interface SmsSendResult {
    messageId: string;
    /** Normalised status right after submission. */
    status: "queued" | "sent" | "delivered" | "failed";
    /** Raw provider status code/text for the audit trail. */
    providerStatus?: string;
    /** Cost in the provider's unit (Kavenegar: Rial). */
    cost?: number | null;
}

/** Remaining balance reported by a provider. */
export interface SmsCredit {
    amount: number;
    /** `rial` for Kavenegar / Ghasedak; `credit` = the provider's own unit (SMS.ir, undocumented). */
    unit: "rial" | "credit";
}

/** Result of a status poll or an inbound delivery report. */
export interface SmsDeliveryStatus {
    messageId: string;
    status: "queued" | "sent" | "delivered" | "failed";
    providerStatus?: string;
    /** Machine code when failed (`blacklisted`, `invalid_number`, `undelivered`, …). */
    errorCode?: string | null;
}

/** Minimal request view a provider needs to parse a delivery-report webhook. */
export interface DeliveryReportRequest {
    body: Record<string, unknown>;
    query: Record<string, unknown>;
    headers: Record<string, string | undefined>;
}

/** One configurable field a provider needs (rendered in docs / a future settings screen). */
export interface ProviderSettingField {
    key: string;
    /** Env var that supplies it platform-wide. */
    env: string;
    label: string;
    secret: boolean;
    required: boolean;
}

export interface SmsProviderMetadata {
    /** Registry key used by `SMS_DRIVER`. */
    id: string;
    name: string;
    /** `false` for the log/mock drivers — refused in production. */
    production: boolean;
    supportsTemplates: boolean;
    supportsDeliveryReports: boolean;
    settings: ProviderSettingField[];
}

/**
 * The whole provider surface. Only `sendText` is mandatory; the optional members light up
 * template sends, status polling and delivery-report webhooks in the engine automatically.
 * Throw {@link SmsProviderError} for every failure so the engine can decide retry vs give up.
 */
export interface SmsProvider {
    readonly metadata: SmsProviderMetadata;
    sendText(request: SmsTextRequest): Promise<SmsSendResult>;
    sendTemplate?(request: SmsTemplateRequest): Promise<SmsSendResult>;
    getStatus?(messageId: string): Promise<SmsDeliveryStatus>;
    /** Parse a delivery-report webhook into zero or more status updates. */
    parseDeliveryReport?(request: DeliveryReportRequest): SmsDeliveryStatus[];
    /** Remaining account balance (the admin "send test SMS" result and `sms:provider-check`). */
    getCredit?(): Promise<SmsCredit>;
}

/**
 * Failure taxonomy. `retryable` drives the engine: transient errors (5xx, timeouts, network) are
 * retried with backoff; auth / credit / bad-recipient errors fail the row immediately because a
 * retry cannot succeed until a human fixes something.
 */
export type SmsErrorKind =
    | "unauthorized"
    | "out_of_credit"
    | "invalid_recipient"
    | "invalid_sender"
    | "template_not_found"
    | "invalid_message"
    | "rate_limited"
    | "server_error"
    | "timeout"
    | "network"
    | "unknown";

const RETRYABLE: ReadonlySet<SmsErrorKind> = new Set(["rate_limited", "server_error", "timeout", "network"]);

export class SmsProviderError extends Error {
    readonly retryable: boolean;

    constructor(
        readonly kind: SmsErrorKind,
        message: string,
        readonly providerStatus?: string,
    ) {
        super(message);
        this.name = "SmsProviderError";
        this.retryable = RETRYABLE.has(kind);
    }
}
