import type PaymentAttempt from "#models/payment_attempt";
import type {
    InitArgs,
    InitResult,
    ParseCallbackArgs,
    ParsedCallback,
    PaymentAdapter,
    PaymentAdapterCapabilities,
    RefundArgs,
    RefundResult,
    VerifyArgs,
    VerifyResult,
} from "#services/adapters/base_redirect_gateway";
import { AmountNotRepresentableError, providerAmountToRial, rialToProviderAmount } from "#services/payments/psp_amount";
import { createPspHttpClient, PspTransportError, redactSecrets } from "#services/payments/psp_http";
import type {
    PspAmountUnit,
    PspCallContext,
    PspInquiryResult,
    PspParsedCallback,
    PspProvider,
    PspProviderMetadata,
    PspSettings,
} from "#services/payments/psp_provider";

/** Hard ceiling per PSP HTTP call unless the gateway sets `timeout_ms`. */
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * The generic engine half of a redirect PSP. Wraps any {@link PspProvider} into the engine's
 * {@link PaymentAdapter}, owning everything a provider should never re-implement:
 *
 * - **amount locking + conversion** — the attempt's frozen `amount_minor` (Rial) is converted to
 *   the provider unit on the way in and the PSP's echo converted back for the mismatch guard;
 * - **transport errors** — {@link PspTransportError} from create → `init` throws (attempt failed,
 *   shopper can retry); from verify → `pending` (the attempt waits for reconcile — a timeout
 *   never fails a payment that may have succeeded);
 * - **status mapping** — `paid` / `already_verified` → success, `pending` → pending, the rest →
 *   tagged failures with stable `error_code`s the i18n catalog translates;
 * - **forensics** — every stored payload passes through {@link redactSecrets}.
 *
 * Side effects (attempt rows, ledger, order transitions, inventory) stay in `PaymentService`.
 */
export class RedirectPspAdapter implements PaymentAdapter {
    readonly code: string;
    readonly capabilities: PaymentAdapterCapabilities;
    readonly provider: PspProviderMetadata;

    /**
     * @param options.allowSandbox `false` in production: an attempt against a provider whose
     *   settings select the PSP sandbox is refused before any HTTP call (sandbox "payments" move
     *   no money, so verifying one would ship an unpaid order).
     */
    constructor(
        private readonly psp: PspProvider,
        private readonly options: { allowSandbox: boolean } = { allowSandbox: true },
    ) {
        this.code = psp.metadata.code;
        this.provider = psp.metadata;
        /**
         * Advertised capabilities come from metadata (what the PSP supports), so a stub still shows
         * accurate admin badges; `refund()` itself returns `refunds_unsupported` until implemented.
         */
        this.capabilities = {
            redirect: true,
            refunds: psp.metadata.capabilities.refunds,
            partial_refunds: psp.metadata.capabilities.partialRefunds,
        };
        if (typeof psp.inquire !== "function") delete (this as Partial<RedirectPspAdapter>).inquire;
        if (typeof psp.parseWebhook !== "function") delete (this as Partial<RedirectPspAdapter>).parseWebhook;
    }

    unit(settings: PspSettings): PspAmountUnit {
        return this.psp.amountUnit?.(settings) ?? this.psp.metadata.amountUnit;
    }

    private context(settings: PspSettings): PspCallContext {
        const timeout = Number(settings.timeout_ms);
        return {
            settings,
            http: createPspHttpClient({
                provider: this.code,
                timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT_MS,
            }),
        };
    }

    /** `true` when the settings select the PSP sandbox. */
    isSandbox(settings: PspSettings): boolean {
        return this.psp.isSandbox?.(settings) ?? false;
    }

    async init(args: InitArgs): Promise<InitResult> {
        const sandbox = this.isSandbox(args.settings);
        if (sandbox && !this.options.allowSandbox) {
            throw new PspRequestRejectedError(
                "gateway_sandbox_in_production",
                `${this.code}: sandbox mode is not allowed in production`,
                null,
            );
        }
        const unit = this.unit(args.settings);
        const amount = rialToProviderAmount(Number(args.attempt.amountMinor), unit);
        const orderRef = String(args.order.orderNumber ?? args.order.id);
        const shopName = args.shop_name ?? "";
        const result = await this.psp.createPayment(
            {
                amount,
                amountUnit: unit,
                callbackUrl: args.return_url,
                orderRef,
                attemptRef: String(args.attempt.id),
                description: shopName ? `سفارش ${orderRef} — ${shopName}` : `سفارش ${orderRef}`,
                shopName,
                mobile: null,
                email: args.order.billingEmail ?? null,
                webhookUrl: args.webhook_url ?? null,
            },
            this.context(args.settings),
        );
        if (!result.ok) {
            throw new PspRequestRejectedError(result.code, result.message, redactSecrets(result.raw));
        }
        return {
            authority: result.authority,
            redirect_url: result.redirectUrl,
            payload: {
                redirect_url: result.redirectUrl,
                amount_unit: unit,
                provider_amount: amount,
                ...(sandbox ? { sandbox: true } : {}),
                request: redactSecrets(result.raw),
            },
        };
    }

    parseCallback(args: ParseCallbackArgs): ParsedCallback {
        const parsed = this.psp.parseCallback(
            {
                method: args.request.method(),
                query: args.request.qs() as Record<string, unknown>,
                body: (args.request.body() ?? {}) as Record<string, unknown>,
            },
            args.settings,
        );
        return toEngineCallback(parsed);
    }

    async verify(args: VerifyArgs): Promise<VerifyResult> {
        const authority = args.attempt.gatewayAuthority ?? args.callback.authority;
        if (!authority) {
            return { ok: false, error_code: "missing_authority", error_message: "No authority to verify", payload: {} };
        }
        const unit = this.unit(args.settings);
        let amount: number;
        try {
            amount = rialToProviderAmount(Number(args.attempt.amountMinor), unit);
        } catch (error) {
            if (error instanceof AmountNotRepresentableError) {
                return { ok: false, error_code: error.errorCode, error_message: error.message, payload: {} };
            }
            throw error;
        }

        let result;
        try {
            result = await this.psp.verifyPayment(
                { authority, amount, amountUnit: unit, attemptRef: String(args.attempt.id) },
                this.context(args.settings),
            );
        } catch (error) {
            if (error instanceof PspTransportError) {
                return {
                    ok: false,
                    pending: true,
                    error_code: error.errorCode,
                    error_message: error.message,
                    payload: { transport_error: error.kind },
                };
            }
            throw error;
        }

        const payload = {
            reference_id: result.referenceId ?? null,
            card_pan_masked: result.cardPanMasked ?? null,
            provider_code: result.providerCode ?? null,
            fee: result.fee ?? null,
            verify: redactSecrets(result.raw),
        };
        if (result.status === "paid" || result.status === "already_verified") {
            if (!result.referenceId) {
                return {
                    ok: false,
                    error_code: "verify_missing_reference",
                    error_message: "PSP reported success without a reference id",
                    payload,
                };
            }
            return {
                ok: true,
                transaction_id: result.referenceId,
                amount_minor: result.amount === undefined ? undefined : providerAmountToRial(result.amount, unit),
                card_pan_masked: result.cardPanMasked,
                already_verified: result.status === "already_verified",
                payload,
            };
        }
        if (result.status === "pending") {
            return {
                ok: false,
                pending: true,
                error_code: "verify_pending",
                error_message: result.message ?? "pending",
                payload,
            };
        }
        const errorCode = {
            amount_mismatch: "amount_mismatch",
            failed: "psp_not_paid",
            not_found: "psp_unknown_authority",
            error: "psp_error",
        }[result.status];
        return {
            ok: false,
            error_code: errorCode,
            error_message: result.message || `${this.code} verify ${result.providerCode ?? result.status}`,
            payload,
        };
    }

    async refund(args: RefundArgs): Promise<RefundResult> {
        if (!this.psp.refund) {
            return { ok: false, error_code: "refunds_unsupported", error_message: `${this.code} does not support refunds` };
        }
        if (!args.attempt.gatewayAuthority) {
            return { ok: false, error_code: "missing_authority", error_message: "Attempt has no authority" };
        }
        const unit = this.unit(args.settings);
        try {
            const result = await this.psp.refund(
                {
                    authority: args.attempt.gatewayAuthority,
                    referenceId: args.attempt.gatewayTransactionId,
                    amount: rialToProviderAmount(args.amount_minor, unit),
                    amountUnit: unit,
                    capturedAmount: rialToProviderAmount(Number(args.attempt.amountMinor), unit),
                    refundedAmount: rialToProviderAmount(args.refunded_minor ?? 0, unit),
                    idempotencyKey: args.idempotency_key,
                    reason: args.reason,
                },
                this.context(args.settings),
            );
            if (result.status === "refunded" || result.status === "pending") {
                return {
                    ok: true,
                    gateway_refund_id: result.refundId ?? `${this.code}:${args.attempt.gatewayAuthority}`,
                    payload: { status: result.status, raw: redactSecrets(result.raw) },
                };
            }
            return {
                ok: false,
                error_code: result.errorCode ?? `psp_refund_${result.providerCode ?? "failed"}`,
                error_message: result.message ?? "refund rejected",
                payload: redactSecrets(result.raw),
            };
        } catch (error) {
            if (error instanceof PspTransportError) {
                return { ok: false, error_code: error.errorCode, error_message: error.message };
            }
            if (error instanceof AmountNotRepresentableError) {
                return { ok: false, error_code: error.errorCode, error_message: error.message };
            }
            throw error;
        }
    }

    async inquire(args: { attempt: PaymentAttempt; settings: Record<string, unknown> }): Promise<PspInquiryResult> {
        if (!this.psp.inquire || !args.attempt.gatewayAuthority) return { status: "unknown", raw: null };
        const result = await this.psp.inquire(
            { authority: args.attempt.gatewayAuthority, attemptRef: String(args.attempt.id) },
            this.context(args.settings),
        );
        return { ...result, raw: redactSecrets(result.raw) };
    }

    parseWebhook(args: { body: Record<string, unknown>; settings: Record<string, unknown> }): PspParsedCallback {
        if (!this.psp.parseWebhook) return { authority: null, status: "failed", raw: null };
        return this.psp.parseWebhook(args.body, args.settings);
    }
}

/** Provider callback → the engine's legacy callback shape. */
export function toEngineCallback(parsed: PspParsedCallback): ParsedCallback {
    const status = parsed.status === "ok" ? "success" : parsed.status;
    return { authority: parsed.authority ?? undefined, status, payload: redactSecrets(parsed.raw) };
}

/** The PSP answered the create call with a business error (bad merchant, amount too low, …). */
export class PspRequestRejectedError extends Error {
    constructor(
        readonly errorCode: string,
        message: string,
        readonly raw: unknown,
    ) {
        super(message);
        this.name = "PspRequestRejectedError";
    }
}
