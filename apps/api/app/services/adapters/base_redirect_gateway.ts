import type { HttpContext } from "@adonisjs/core/http";

import type Order from "#models/order";
import type PaymentAttempt from "#models/payment_attempt";
import type { PspInquiryResult, PspParsedCallback, PspProviderMetadata } from "#services/payments/psp_provider";

/**
 * Engine-facing adapter shape. Controllers and {@link PaymentService} branch on capabilities,
 * never on the concrete adapter class.
 *
 * There are two kinds of adapters:
 *
 * - **Offline gateways** (`cod`, `bank_transfer`) implement this interface directly.
 * - **Redirect PSPs** are never written against this interface. They implement the much smaller
 *   `PspProvider` contract (`#services/payments/psp_provider`) and are wrapped by
 *   `RedirectPspAdapter`, which owns amount conversion, transport-error mapping, retries and
 *   payload redaction. Register them with `registerPspProvider()`.
 *
 * **Money units**: every monetary argument and return here is in canonical Rial minor units
 * (matches `orders.grand_total`). Provider-unit conversion happens inside `RedirectPspAdapter`.
 */
export interface PaymentAdapterCapabilities {
    /** PSP requires a browser redirect to a hosted page (vs. in-place capture or no-op). */
    redirect: boolean;
    /** PSP exposes a refund endpoint that the adapter can call. */
    refunds: boolean;
    /** PSP supports partial refunds (only meaningful when `refunds` is true). */
    partial_refunds: boolean;
}

export interface InitArgs {
    order: Order;
    attempt: PaymentAttempt;
    /** Decrypted gateway settings (merchant_id, api_key, …) sourced from `payment_gateways.settings`. */
    settings: Record<string, unknown>;
    /** Absolute callback URL the PSP should hand control back to after auth. */
    return_url: string;
    /** Absolute server-to-server notification URL (PSPs with webhook support). */
    webhook_url?: string | null;
    /** Shop display name for the PSP's hosted page / description. */
    shop_name?: string;
}

export interface InitResult {
    /** PSP intermediate token (ZarinPal `Authority`, IDPay `id`). Persisted on the attempt row. */
    authority?: string;
    /** Where the storefront should redirect the browser. `null` for non-redirect gateways (cod, bank_transfer). */
    redirect_url: string | null;
    /** Free-form PSP payload for forensic stamping (secrets redacted). */
    payload?: unknown;
}

export interface ParsedCallback {
    authority?: string;
    transaction_id?: string;
    status: "success" | "failed" | "cancelled";
    payload: unknown;
}

export interface ParseCallbackArgs {
    request: HttpContext["request"];
    settings: Record<string, unknown>;
}

export interface VerifyArgs {
    attempt: PaymentAttempt;
    callback: ParsedCallback;
    settings: Record<string, unknown>;
}

/**
 * `ok: true` — paid (or already verified by an earlier call). `ok: false, pending: true` — the
 * outcome is not known yet (bank settling, PSP timeout/5xx): the attempt stays
 * `awaiting_callback` for reconcile instead of failing a payment that may have succeeded.
 */
export type VerifyResult =
    | {
          ok: true;
          transaction_id: string;
          amount_minor?: number;
          card_pan_masked?: string;
          already_verified?: boolean;
          payload: unknown;
      }
    | { ok: false; pending?: boolean; error_code: string; error_message: string; payload: unknown };

export interface RefundArgs {
    attempt: PaymentAttempt;
    amount_minor: number;
    /** Sum of earlier successful PSP refunds on this attempt (Rial minor units). */
    refunded_minor?: number;
    /** Stable per-refund key so a retried call can be recognised by the PSP adapter. */
    idempotency_key?: string;
    reason?: string;
    settings: Record<string, unknown>;
}

export type RefundResult =
    | { ok: true; gateway_refund_id: string; payload?: unknown }
    | { ok: false; error_code: string; error_message: string; payload?: unknown };

/**
 * Adapter contract. `init` is mandatory for every gateway. `parseCallback` / `verify` are
 * mandatory only for `capabilities.redirect=true` gateways. `refund` / `inquire` /
 * `parseWebhook` are optional and only present when the PSP supports them.
 */
export interface PaymentAdapter {
    readonly code: string;
    readonly capabilities: PaymentAdapterCapabilities;
    /** Present for PSP-backed adapters: display name, settings schema, status, dev-only flag. */
    readonly provider?: PspProviderMetadata;

    init(args: InitArgs): Promise<InitResult>;
    parseCallback?(args: ParseCallbackArgs): ParsedCallback;
    verify?(args: VerifyArgs): Promise<VerifyResult>;
    refund?(args: RefundArgs): Promise<RefundResult>;
    inquire?(args: { attempt: PaymentAttempt; settings: Record<string, unknown> }): Promise<PspInquiryResult>;
    parseWebhook?(args: { body: Record<string, unknown>; settings: Record<string, unknown> }): PspParsedCallback;
}
