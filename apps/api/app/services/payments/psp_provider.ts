import type { PspHttpClient } from "#services/payments/psp_http";

/**
 * The provider contract for redirect-style PSPs (the Iranian norm: ZarinPal, IDPay, Zibal, Pay.ir,
 * NextPay, Sep, …). A provider is ONLY the PSP's wire protocol — four HTTP calls and one
 * query-string parser. Everything provider-agnostic (payment attempts, idempotency, amount locking,
 * callback ledger, order transitions, inventory, retries, reconciliation, audit, error copy,
 * webhook signatures) lives in the engine (`RedirectPspAdapter` + `PaymentService`), so adding a
 * PSP is:
 *
 *   1. a class implementing {@link PspProvider} (see `providers/zarinpal_provider.ts`),
 *   2. one `registerPspProvider(...)` line in `payment_adapter_registry.ts`.
 *
 * **Amounts** crossing this boundary are already in the provider's unit
 * ({@link PspProviderMetadata.amountUnit}); the engine converts from canonical Rial minor units
 * before calling in and back again on the way out. Providers never see `orders.grand_total`.
 *
 * **Errors**: transport failures (timeout, DNS, 5xx) are thrown by the injected
 * {@link PspHttpClient} as `PspTransportError` and handled by the engine (verify/inquire are
 * retried; a verify that keeps timing out leaves the attempt for reconcile, never fails it).
 * Business outcomes are returned as typed results — providers should not throw for "card
 * declined", "already verified", "amount mismatch".
 */

export type PspAmountUnit = "rial" | "toman";

export interface LocalizedText {
    fa: string;
    en: string;
}

/** One field on the admin settings form. `secret` fields are masked on read (see the gateway transformer). */
export interface PspSettingField {
    key: string;
    type: "text" | "secret" | "url" | "boolean" | "number" | "select";
    label: LocalizedText;
    help?: LocalizedText;
    required?: boolean;
    /** Value the provider uses when the setting is unset. Shown as the form's initial value. */
    default?: string | number | boolean;
    options?: ReadonlyArray<{ value: string; label: LocalizedText }>;
}

export interface PspCapabilities {
    /** Provider implements {@link PspProvider.refund}. */
    refunds: boolean;
    /** Refund accepts an amount below the captured total. */
    partialRefunds: boolean;
    /** Provider implements {@link PspProvider.inquire} — reconcile uses it to triage stranded attempts. */
    inquiry: boolean;
    /** Provider implements {@link PspProvider.parseWebhook} (server-to-server notification). */
    webhook: boolean;
}

export interface PspProviderMetadata {
    /** Stable code; matches `payment_gateways.code` and the `/payment/callback/:code` segment. */
    code: string;
    displayName: LocalizedText;
    /**
     * `live` — validated end to end against the PSP (or a dev-only provider that is safe to enable).
     * `stub` — known to the platform but not validated; the admin cannot enable it and the
     * storefront refuses it with `E_GATEWAY_NOT_IMPLEMENTED`. Flip to `live` in the same PR that
     * proves the integration against the PSP sandbox.
     */
    status: "live" | "stub";
    /** Never registered (and therefore never selectable or callable) when `app.inProduction`. */
    devOnly?: boolean;
    /** Default unit for amounts sent to the PSP. A provider may let settings override it ({@link PspProvider.amountUnit}). */
    amountUnit: PspAmountUnit;
    capabilities: PspCapabilities;
    /** Admin settings form schema. Keys land in `payment_gateways.settings`. */
    settings: ReadonlyArray<PspSettingField>;
    /** Optional HMAC webhook posture — header carrying the hex SHA-256 HMAC of the raw body + the env var holding the secret. */
    webhook?: { signatureHeader: string; secretEnvKey: string; devFallbackSecret?: string };
    docsUrl?: string;
}

/**
 * Decrypted `payment_gateways.settings`. The engine also injects `__app_base_url` (this API's
 * public origin, = the callback base) so self-hosted endpoints like the mock PSP resolve without
 * extra configuration; real providers ignore it.
 */
export type PspSettings = Record<string, unknown>;

/** Everything a provider call may need besides its arguments. */
export interface PspCallContext {
    settings: PspSettings;
    http: PspHttpClient;
}

export interface PspCreatePaymentRequest {
    /** Amount in the provider unit. */
    amount: number;
    amountUnit: PspAmountUnit;
    /** Absolute callback URL the PSP redirects the shopper back to. */
    callbackUrl: string;
    /** Human order reference (order number) — what the shopper sees on the PSP page. */
    orderRef: string;
    /** Calibra `payment_attempts.id`, unique per try; some PSPs require a unique `order_id` per request. */
    attemptRef: string;
    description: string;
    shopName: string;
    mobile?: string | null;
    email?: string | null;
    /** Engine's server-to-server notification URL, for providers with `capabilities.webhook`. */
    webhookUrl?: string | null;
}

export type PspCreatePaymentResult =
    | { ok: true; authority: string; redirectUrl: string; raw: unknown }
    | { ok: false; code: string; message: string; raw: unknown };

export interface PspCallbackInput {
    method: string;
    query: Record<string, unknown>;
    body: Record<string, unknown>;
}

export interface PspParsedCallback {
    /** PSP token identifying the payment; `null` when the request carries none (stray hit). */
    authority: string | null;
    /** What the PSP *claims* happened. Never trusted on its own — `ok` is always followed by verify. */
    status: "ok" | "cancelled" | "failed";
    raw: unknown;
}

export interface PspVerifyRequest {
    authority: string;
    /** Locked amount from the attempt row, in the provider unit. */
    amount: number;
    amountUnit: PspAmountUnit;
    /**
     * The `attemptRef` sent with {@link PspCreatePaymentRequest} (Calibra `payment_attempts.id`).
     * PSPs that key verify on the merchant's own order id (IDPay's `order_id`) echo it back here.
     */
    attemptRef?: string;
}

/** Read-only status lookup. `attemptRef` mirrors {@link PspVerifyRequest.attemptRef}. */
export interface PspInquiryRequest {
    authority: string;
    attemptRef?: string;
}

/**
 * `paid` — first successful verify. `already_verified` — the PSP verified this authority before
 * (our earlier verify response was lost); the engine treats it as paid. `pending` — the bank has
 * not settled yet, retry later (reconcile picks it up). `amount_mismatch` — the PSP says the
 * captured amount differs. `failed` — not paid / cancelled / expired. `not_found` — unknown
 * authority. `error` — the PSP answered with an error we can't classify.
 */
export type PspVerifyStatus = "paid" | "already_verified" | "pending" | "amount_mismatch" | "failed" | "not_found" | "error";

export interface PspVerifyResult {
    status: PspVerifyStatus;
    /** Bank/PSP reference id (ZarinPal `ref_id`, Shaparak RRN, …). Required for `paid` / `already_verified`. */
    referenceId?: string;
    /** Masked card number as the PSP reports it, e.g. `502229******5995`. */
    cardPanMasked?: string;
    cardHash?: string;
    /** Amount the PSP reports as captured, in the provider unit, when it echoes one. */
    amount?: number;
    fee?: number;
    /** Raw PSP status/error code for forensics (`100`, `-51`, …). */
    providerCode?: string;
    message?: string;
    raw: unknown;
}

export interface PspRefundRequest {
    authority: string;
    referenceId: string | null;
    /** Amount to refund now, in the provider unit. */
    amount: number;
    amountUnit: PspAmountUnit;
    /** Amount the shopper paid on this attempt, in the provider unit. */
    capturedAmount: number;
    /** Sum of earlier successful refunds on this attempt, in the provider unit (0 for the first). */
    refundedAmount: number;
    /**
     * Stable per-refund key (Calibra `order_refunds.id`). Providers that can list a payment's
     * refunds use it to recognise a refund an earlier, timed-out call already created, so a retry
     * never refunds twice.
     */
    idempotencyKey?: string;
    reason?: string;
}

export interface PspRefundResult {
    status: "refunded" | "pending" | "failed";
    refundId?: string;
    /**
     * Stable engine error code for a failed refund (`refund_window_expired`,
     * `refund_requires_access_token`, …) — the `payments.reasons.*` i18n key. Defaults to
     * `psp_refund_<providerCode>`.
     */
    errorCode?: string;
    providerCode?: string;
    message?: string;
    raw: unknown;
}

export interface PspInquiryResult {
    /** `verified` — paid AND verified; `paid` — paid at the bank, awaiting merchant verify. */
    status: "paid" | "verified" | "pending" | "failed" | "reversed" | "not_found" | "unknown";
    providerCode?: string;
    raw: unknown;
}

export interface PspProvider {
    readonly metadata: PspProviderMetadata;

    /** Unit used for this merchant (settings may override the metadata default). */
    amountUnit?(settings: PspSettings): PspAmountUnit;

    /** Ask the PSP for a payment token + hosted-page URL. Not retried (not idempotent at most PSPs). */
    createPayment(request: PspCreatePaymentRequest, ctx: PspCallContext): Promise<PspCreatePaymentResult>;

    /** Pure: read the shopper's return hop (query for GET, form body for POST). No HTTP. */
    parseCallback(input: PspCallbackInput, settings: PspSettings): PspParsedCallback;

    /** Confirm with the PSP that the authority was paid for `amount`. Safe to call repeatedly. */
    verifyPayment(request: PspVerifyRequest, ctx: PspCallContext): Promise<PspVerifyResult>;

    refund?(request: PspRefundRequest, ctx: PspCallContext): Promise<PspRefundResult>;

    /** Read-only status lookup used by reconcile before deciding to verify or expire. */
    inquire?(request: PspInquiryRequest, ctx: PspCallContext): Promise<PspInquiryResult>;

    /**
     * `true` when these settings point the provider at the PSP's sandbox (test merchant, fake
     * money). The engine refuses sandbox payments in production — a sandbox "paid" would ship an
     * order nobody paid for.
     */
    isSandbox?(settings: PspSettings): boolean;

    /** Parse an (already signature-checked) server-to-server notification body. */
    parseWebhook?(body: Record<string, unknown>, settings: PspSettings): PspParsedCallback;
}

/** Reads a string setting, falling back to the field default declared in the provider metadata. */
export function readSetting(provider: Pick<PspProvider, "metadata">, settings: PspSettings, key: string): string {
    const raw = settings[key];
    if (typeof raw === "string" && raw.trim() !== "") return raw.trim();
    if (typeof raw === "number" || typeof raw === "boolean") return String(raw);
    const field = provider.metadata.settings.find((f) => f.key === key);
    return field?.default === undefined ? "" : String(field.default);
}

/** Boolean setting with the metadata default; accepts `true`/`"true"`/`"1"`. */
export function readBooleanSetting(provider: Pick<PspProvider, "metadata">, settings: PspSettings, key: string): boolean {
    const value = readSetting(provider, settings, key);
    return value === "true" || value === "1";
}
