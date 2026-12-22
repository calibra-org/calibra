import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";
import emitter from "@adonisjs/core/services/emitter";
import logger from "@adonisjs/core/services/logger";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import * as Sentry from "@sentry/node";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import { PaymentAttemptStatus } from "#enums/payment_attempt_status";
import {
    GatewayNotConfiguredException,
    GatewayNotImplementedException,
    PaymentInitFailedException,
} from "#exceptions/payment_exceptions";
import Order from "#models/order";
import PaymentAttempt from "#models/payment_attempt";
import type PaymentGateway from "#models/payment_gateway";
import type { ParsedCallback, PaymentAdapter, VerifyResult } from "#services/adapters/base_redirect_gateway";
import { recordPaymentAttempt, recordPaymentPhase } from "#services/metrics/domain_metrics";
import { orderStateMachine } from "#services/order_state_machine";
import { paymentAdapterRegistry } from "#services/payment_adapter_registry";
import {
    type PaymentReturn,
    type PaymentReturnResolver,
    paymentReturnResolvers,
} from "#services/payments/payment_return_resolvers";
import { PaymentUrls } from "#services/payments/payment_urls";
import { AmountNotRepresentableError } from "#services/payments/psp_amount";
import { PspTransportError } from "#services/payments/psp_http";
import { verifyHmacSha256 } from "#services/payments/psp_signature";
import { PspRequestRejectedError, toEngineCallback } from "#services/payments/redirect_psp_adapter";
import SettingsService from "#services/settings_service";
import { withTenantTransaction } from "#services/tenant_context";
import { webhookIdempotencyService } from "#services/webhook_idempotency_service";
import env from "#start/env";

export interface PaymentInitResult {
    attempt: PaymentAttempt;
    /** `null` for non-redirect gateways (cod, bank_transfer). */
    redirect_url: string | null;
}

export interface PaymentCallbackResult {
    order: Order;
    attempt: PaymentAttempt | null;
    /** Absolute URL the controller should `response.redirect()` to. */
    redirect: string;
    /** What this delivery did — `verified`, `pending`, `failed`, `replayed`, … (webhook responses echo it). */
    outcome: string;
}

export interface PaymentRefundResult {
    ok: boolean;
    gateway_refund_id?: string;
    error_code?: string;
    error_message?: string;
}

/** Result of {@link PaymentService.reconcileAttempt}. */
export type ReconcileOutcome = "verified" | "failed" | "pending" | "skipped";

/** Outcome of applying a verify result to a locked attempt + order. */
type VerifyOutcome = "verified" | "pending" | "failed";

/** Default PSP page lifetime; an `awaiting_callback` attempt older than this that the PSP calls "in bank" is abandoned. */
const DEFAULT_PAYMENT_EXPIRY_MINUTES = 15;

/**
 * The provider-agnostic payment engine. Owns every side effect of the lifecycle — attempt rows,
 * the callback idempotency ledger, amount locking, order transitions (which reserve/release
 * stock through the state machine), metrics, Sentry signals — and calls adapters only for the
 * PSP conversation. Four entry points share one verification path ({@link applyVerifyResult}):
 *
 * - {@link init} — create the attempt, ask the PSP for an authority, return the hosted-page URL;
 * - {@link verifyCallback} — the shopper's browser returns from the PSP;
 * - {@link handleWebhook} — the PSP notifies server-to-server (HMAC-checked);
 * - {@link reconcileAttempt} — `payments:reconcile` re-verifies an attempt whose callback never came.
 *
 * Concurrency: callback / webhook / reconcile lock the attempt and the order `FOR UPDATE` inside
 * one transaction, so whichever arrives second sees the first's outcome; the ledger
 * (`processed_webhook_events`) makes repeated deliveries of the same event a no-op.
 */
export class PaymentService {
    private readonly urls: PaymentUrls;

    constructor(private readonly settings = new SettingsService()) {
        this.urls = new PaymentUrls(settings);
    }

    /**
     * Materialize a `payment_attempts` row (amount locked from the order), call the adapter's
     * `init`, and stash the result. Redirect gateways move the attempt to `awaiting_callback`;
     * offline gateways (cod, bank_transfer) are verified inline and the order goes `on_hold`.
     *
     * Idempotent on `(order_id, idempotency_key)`. PSP failures surface as
     * {@link PaymentInitFailedException} (502) with a stable `reason`.
     */
    async init(order: Order, gatewayId: number | bigint, idempotencyKey: string | null): Promise<PaymentInitResult> {
        const initStartedAt = process.hrtime.bigint();
        if (idempotencyKey) {
            const existing = await PaymentAttempt.query()
                .where("order_id", Number(order.id))
                .where("idempotency_key", idempotencyKey)
                .first();
            if (existing) {
                return { attempt: existing, redirect_url: this.redirectUrlFromAttemptPayload(existing) };
            }
        }

        const { adapter, gateway } = await paymentAdapterRegistry.resolveForGatewayId(gatewayId);
        const attempt = await withTenantTransaction(async (trx) => {
            const row = new PaymentAttempt();
            row.useTransaction(trx);
            row.orderId = order.id;
            row.gatewayId = gateway.id;
            row.gatewayCodeSnapshot = gateway.code;
            row.status = PaymentAttemptStatus.Initiated;
            row.amountMinor = Number(order.grandTotal);
            row.currency = order.currency;
            row.idempotencyKey = idempotencyKey;
            row.gatewayPayload = {};
            row.initiatedAt = DateTime.utc();
            await row.save();
            return row;
        });
        recordPaymentAttempt(gateway.code, PaymentAttemptStatus.Initiated);

        let initResult: Awaited<ReturnType<typeof adapter.init>>;
        try {
            initResult = await adapter.init({
                order,
                attempt,
                settings: await this.adapterSettings(gateway),
                return_url: await this.urls.callbackUrl(gateway.code),
                webhook_url: adapter.parseWebhook ? await this.urls.webhookUrl(gateway.code) : null,
                shop_name: await this.settings.get<string>("general", "shop_name", ""),
            });
        } catch (error) {
            const reason = initErrorReason(error);
            attempt.status = PaymentAttemptStatus.Failed;
            attempt.errorCode = reason;
            attempt.errorMessage = String((error as Error)?.message ?? "init threw").slice(0, 500);
            attempt.gatewayPayload = error instanceof PspRequestRejectedError ? { request: error.raw } : {};
            await attempt.save();
            await this.linkLatest(order, attempt);
            recordPaymentAttempt(gateway.code, PaymentAttemptStatus.Failed);
            recordPaymentPhase(gateway.code, "init", Number(process.hrtime.bigint() - initStartedAt) / 1e9);
            logger.warn(
                { gateway: gateway.code, order_id: Number(order.id), attempt_id: Number(attempt.id), reason },
                "payment_init_failed",
            );
            if (error instanceof GatewayNotImplementedException || error instanceof GatewayNotConfiguredException) throw error;
            throw new PaymentInitFailedException(gateway.code, reason);
        }

        await withTenantTransaction(async (trx) => {
            attempt.useTransaction(trx);
            attempt.gatewayPayload = (initResult.payload as Record<string, unknown>) ?? {};
            if (initResult.authority) attempt.gatewayAuthority = initResult.authority;

            if (adapter.capabilities.redirect) {
                if (!initResult.redirect_url) {
                    attempt.status = PaymentAttemptStatus.Failed;
                    attempt.errorCode = "init_no_redirect";
                    attempt.errorMessage = "Adapter returned no redirect_url despite capabilities.redirect";
                } else {
                    attempt.status = PaymentAttemptStatus.AwaitingCallback;
                }
                await attempt.save();
            } else {
                /**
                 * cod / bank_transfer: no PSP callback ever arrives, so the attempt is verified
                 * inline and the order goes to on_hold. Treasury reconciles offline.
                 */
                attempt.status = PaymentAttemptStatus.Verified;
                attempt.verifiedAt = DateTime.utc();
                await attempt.save();
                if (order.status === OrderStatus.Pending) {
                    await orderStateMachine.transition(order, OrderStatus.OnHold, {
                        reason: `payment.${gateway.code}.no_redirect`,
                        trx,
                    });
                }
            }
        });

        await this.linkLatest(order, attempt);
        recordPaymentAttempt(gateway.code, attempt.status);
        recordPaymentPhase(gateway.code, "init", Number(process.hrtime.bigint() - initStartedAt) / 1e9);
        return { attempt, redirect_url: initResult.redirect_url };
    }

    /**
     * Shopper returns from the PSP (GET or POST). Parses the hop, then runs the shared
     * ledger → lock → verify → transition path. Always resolves to a redirect URL.
     */
    async verifyCallback(gatewayCode: string, request: HttpContext["request"]): Promise<PaymentCallbackResult> {
        const startedAt = process.hrtime.bigint();
        const { adapter, gateway } = await paymentAdapterRegistry.resolveForCode(gatewayCode);
        if (!adapter.parseCallback || !adapter.verify) {
            throw new GatewayNotConfiguredException(gatewayCode, `Gateway "${gatewayCode}" does not support callbacks`);
        }
        const settings = await this.adapterSettings(gateway);
        const parsed = adapter.parseCallback({ request, settings });
        const rawBody = request.raw() ?? JSON.stringify(request.all() ?? {});
        const result = await this.processReturn({ adapter, gateway, parsed, settings, rawBody, source: "callback" });
        recordPaymentPhase(gatewayCode, "callback", Number(process.hrtime.bigint() - startedAt) / 1e9);
        return result;
    }

    /**
     * Server-to-server PSP notification. The raw body must carry a valid HMAC-SHA256 in the
     * provider's signature header (secret from the provider's env key; dev-only providers may
     * fall back to a documented dev secret outside production). Processing shares the callback
     * path but uses its own ledger key, so a webhook racing the browser return is safe either way.
     */
    async handleWebhook(
        gatewayCode: string,
        rawBody: string,
        headers: Record<string, string | undefined>,
    ): Promise<{ outcome: string; status: number }> {
        const { adapter, gateway } = await paymentAdapterRegistry.resolveForCode(gatewayCode);
        const webhook = adapter.provider?.webhook;
        if (!adapter.parseWebhook || !webhook) {
            throw new GatewayNotConfiguredException(gatewayCode, `Gateway "${gatewayCode}" does not send webhooks`);
        }
        const secret = this.webhookSecret(webhook, adapter.provider?.devOnly ?? false);
        if (!secret) return { outcome: "signature_config_missing", status: 401 };
        if (!verifyHmacSha256(rawBody, headers[webhook.signatureHeader.toLowerCase()], secret)) {
            logger.warn({ gateway: gatewayCode }, "payment_webhook_bad_signature");
            return { outcome: "bad_signature", status: 401 };
        }
        let body: Record<string, unknown>;
        try {
            body = JSON.parse(rawBody) as Record<string, unknown>;
        } catch {
            return { outcome: "invalid_body", status: 400 };
        }
        const settings = await this.adapterSettings(gateway);
        const parsed = toEngineCallback(adapter.parseWebhook({ body, settings }));
        const result = await this.processReturn({ adapter, gateway, parsed, settings, rawBody, source: "webhook" });
        return { outcome: result.outcome, status: 200 };
    }

    /**
     * Re-verify one `awaiting_callback` attempt directly with the PSP (the callback never came:
     * shopper closed the tab, bank timeout, network). With an `inquire`-capable provider, an
     * attempt the PSP still reports "in bank" is left alone until the payment page has expired —
     * verifying it earlier would fail a payment the shopper may be completing right now.
     */
    async reconcileAttempt(attemptId: number, options: { expiryMinutes?: number } = {}): Promise<ReconcileOutcome> {
        const expiryMinutes = options.expiryMinutes ?? DEFAULT_PAYMENT_EXPIRY_MINUTES;
        const result = await withTenantTransaction(async (trx) => {
            const attempt = await PaymentAttempt.query({ client: trx }).where("id", attemptId).forUpdate().first();
            if (!attempt || attempt.status !== PaymentAttemptStatus.AwaitingCallback) return { outcome: "skipped" as const };
            let resolved: { adapter: PaymentAdapter; gateway: PaymentGateway };
            try {
                resolved = await paymentAdapterRegistry.resolveForGatewayId(attempt.gatewayId);
            } catch {
                return { outcome: "skipped" as const };
            }
            const { adapter, gateway } = resolved;
            if (!adapter.verify) return { outcome: "skipped" as const };
            // oxlint-disable-next-line raayti/orders-listed-scope -- the payment engine settles every order, a document order included
            const order = await Order.query({ client: trx }).where("id", Number(attempt.orderId)).forUpdate().firstOrFail();
            const settings = await this.adapterSettings(gateway);
            const ageMinutes = DateTime.utc().diff(attempt.initiatedAt, "minutes").minutes;

            if (adapter.inquire) {
                let inquiry;
                try {
                    inquiry = await adapter.inquire({ attempt, settings });
                } catch (error) {
                    if (error instanceof PspTransportError) return { outcome: "pending" as const };
                    throw error;
                }
                if (inquiry.status === "failed" || inquiry.status === "reversed" || inquiry.status === "not_found") {
                    await this.markFailed(attempt, order, trx, {
                        errorCode: inquiry.status === "reversed" ? "psp_reversed" : "psp_not_paid",
                        reason: `payment.${gateway.code}.reconcile_${inquiry.status}`,
                        payload: { ...(attempt.gatewayPayload as Record<string, unknown>), inquiry: inquiry.raw },
                    });
                    return { outcome: "failed" as const, attempt, order, gateway };
                }
                if ((inquiry.status === "pending" || inquiry.status === "unknown") && ageMinutes < expiryMinutes) {
                    return { outcome: "pending" as const };
                }
            }

            const verifyResult = await adapter.verify({
                attempt,
                callback: {
                    authority: attempt.gatewayAuthority ?? undefined,
                    status: "success",
                    payload: { source: "reconcile" },
                },
                settings,
            });
            const outcome = await this.applyVerifyResult({
                attempt,
                order,
                trx,
                verifyResult,
                gatewayCode: gateway.code,
                source: "reconcile",
            });
            return { outcome, attempt, order, gateway };
        });

        if ("attempt" in result && result.attempt) {
            await this.afterTransition(result.order, result.attempt, result.gateway.code);
        }
        return result.outcome;
    }

    /**
     * Call the adapter's `refund` if available. Returns `ok: false` (not throwing) when the
     * gateway doesn't support refunds, so refund bookkeeping can fall through to manual
     * reconciliation gracefully.
     *
     * Every successful PSP refund is appended to the attempt's `gateway_payload.refunds` ledger
     * (with `refundKey` when given). The ledger makes the call idempotent — a key already on it
     * returns the recorded refund without calling the PSP again — and bounds partial refunds: the
     * ledger sum plus this amount may not exceed what the shopper paid. The attempt flips to
     * `refunded` once the ledger covers the captured amount.
     */
    async refund(order: Order, amountMinor: number, reason?: string, refundKey?: string): Promise<PaymentRefundResult> {
        const refundStartedAt = process.hrtime.bigint();
        const attempt = await PaymentAttempt.query()
            .where("order_id", Number(order.id))
            .whereIn("status", [PaymentAttemptStatus.Verified, PaymentAttemptStatus.Refunded])
            .orderBy("verified_at", "desc")
            .first();
        if (!attempt) {
            return { ok: false, error_code: "no_verified_attempt", error_message: "Order has no verified payment to refund" };
        }
        const { adapter, gateway } = await paymentAdapterRegistry.resolveForGatewayId(attempt.gatewayId);
        if (!adapter.refund || !adapter.capabilities.refunds) {
            return {
                ok: false,
                error_code: "refunds_unsupported",
                error_message: `Gateway "${gateway.code}" does not support refunds`,
            };
        }
        const payload = (attempt.gatewayPayload as Record<string, unknown>) ?? {};
        const ledger = (Array.isArray(payload.refunds) ? payload.refunds : []) as Array<Record<string, unknown>>;
        if (refundKey) {
            const previous = ledger.find((entry) => entry.refund_key === refundKey);
            if (previous) return { ok: true, gateway_refund_id: String(previous.refund_id) };
        }
        const capturedMinor = Number(attempt.amountMinor);
        const refundedMinor = ledger.reduce((sum, entry) => sum + (Number(entry.amount_minor) || 0), 0);
        if (refundedMinor + amountMinor > capturedMinor) {
            return {
                ok: false,
                error_code: "refund_exceeds_captured",
                error_message: `Refund of ${amountMinor} exceeds the ${capturedMinor - refundedMinor} still refundable on this payment`,
            };
        }
        if (!adapter.capabilities.partial_refunds && (refundedMinor > 0 || amountMinor < capturedMinor)) {
            return {
                ok: false,
                error_code: "partial_refunds_unsupported",
                error_message: `Gateway "${gateway.code}" only refunds the full payment`,
            };
        }
        const result = await adapter.refund({
            attempt,
            amount_minor: amountMinor,
            refunded_minor: refundedMinor,
            idempotency_key: refundKey,
            reason,
            settings: await this.adapterSettings(gateway),
        });
        if (result.ok) {
            attempt.gatewayPayload = {
                ...payload,
                refunds: [
                    ...ledger,
                    {
                        refund_id: result.gateway_refund_id,
                        amount_minor: amountMinor,
                        at: DateTime.utc().toISO(),
                        ...(refundKey ? { refund_key: refundKey } : {}),
                    },
                ],
            };
            if (refundedMinor + amountMinor >= capturedMinor) attempt.status = PaymentAttemptStatus.Refunded;
            await attempt.save();
            recordPaymentAttempt(gateway.code, PaymentAttemptStatus.Refunded);
        }
        recordPaymentPhase(gateway.code, "refund", Number(process.hrtime.bigint() - refundStartedAt) / 1e9);
        return result;
    }

    /** Fallback failure URL for the callback controller's last-resort catch. */
    async failedReturnUrl(reason: string): Promise<string> {
        const { failed } = await this.urls.returnUrls();
        return attachParams(failed, { reason });
    }

    /**
     * Shared ledger → lock → verify → transition path for browser callbacks and webhooks.
     */
    private async processReturn(args: {
        adapter: PaymentAdapter;
        gateway: PaymentGateway;
        parsed: ParsedCallback;
        settings: Record<string, unknown>;
        rawBody: string;
        source: "callback" | "webhook";
    }): Promise<PaymentCallbackResult> {
        const { adapter, gateway, parsed, settings, rawBody, source } = args;
        const gatewayCode = gateway.code;
        const returnUrls = await this.urls.returnUrls();
        if (!parsed.authority) {
            return {
                order: undefined as unknown as Order,
                attempt: null,
                redirect: attachParams(returnUrls.failed, { reason: "missing_authority" }),
                outcome: "missing_authority",
            };
        }
        const authority = String(parsed.authority);

        const result = await withTenantTransaction(async (trx) => {
            const attempt = await PaymentAttempt.query({ client: trx })
                .where("gateway_id", Number(gateway.id))
                .where("gateway_authority", authority)
                .forUpdate()
                .first();
            if (!attempt) {
                throw new Exception("No matching payment attempt found for callback", {
                    status: 404,
                    code: "E_PAYMENT_ATTEMPT_NOT_FOUND",
                });
            }
            // oxlint-disable-next-line raayti/orders-listed-scope -- the payment engine settles every order, a document order included
            const order = await Order.query({ client: trx }).where("id", Number(attempt.orderId)).forUpdate().firstOrFail();

            /**
             * Idempotency ledger gate: a duplicate `(provider, event_id)` short-circuits to a
             * redirect derived from the attempt's CURRENT state (reconcile may have settled it
             * since the first delivery) — no second verify, no double transition.
             */
            const ledger = await webhookIdempotencyService.record(
                {
                    provider: gatewayCode,
                    eventId: source === "webhook" ? `webhook:${authority}` : authority,
                    eventKind: `payment.${source}.${parsed.status}`,
                    paymentAttemptId: attempt.id,
                    orderId: order.id,
                    rawBody,
                },
                trx,
            );
            if (ledger.replayed) {
                return { order, attempt, outcome: "replayed", changed: false };
            }
            const ledgerRow = ledger.inserted;

            if (parsed.status === "cancelled" || parsed.status === "failed") {
                if (
                    attempt.status === PaymentAttemptStatus.AwaitingCallback ||
                    attempt.status === PaymentAttemptStatus.Initiated
                ) {
                    await this.markFailed(attempt, order, trx, {
                        status: parsed.status === "cancelled" ? PaymentAttemptStatus.Cancelled : PaymentAttemptStatus.Failed,
                        errorCode: parsed.status === "cancelled" ? "psp_cancelled" : "psp_failed",
                        reason: `payment.${gatewayCode}.${parsed.status}`,
                        payload: { ...(attempt.gatewayPayload as Record<string, unknown>), callback: parsed.payload },
                    });
                }
                await webhookIdempotencyService.finalize(ledgerRow, parsed.status, { trx });
                return { order, attempt, outcome: parsed.status, changed: true };
            }

            if (attempt.status === PaymentAttemptStatus.Verified || attempt.status === PaymentAttemptStatus.Refunded) {
                /**
                 * Out-of-order delivery: settled already (by the webhook, reconcile, or an earlier
                 * callback under a different ledger key). Serve the success URL, change nothing.
                 */
                await webhookIdempotencyService.finalize(ledgerRow, "verified_out_of_order", { trx });
                return { order, attempt, outcome: "verified", changed: false };
            }
            if (attempt.status !== PaymentAttemptStatus.AwaitingCallback) {
                await webhookIdempotencyService.finalize(ledgerRow, "attempt_closed", { trx });
                return { order, attempt, outcome: "attempt_closed", changed: false };
            }

            const verifyResult = await adapter.verify!({ attempt, callback: parsed, settings });
            const outcome = await this.applyVerifyResult({ attempt, order, trx, verifyResult, gatewayCode, source });
            await webhookIdempotencyService.finalize(
                ledgerRow,
                outcome === "failed" ? (attempt.errorCode ?? "verify_failed") : outcome,
                {
                    trx,
                },
            );
            return { order, attempt, outcome, changed: true };
        });

        if (result.changed) {
            await this.afterTransition(result.order, result.attempt, gatewayCode);
        }
        return {
            order: result.order,
            attempt: result.attempt,
            outcome: result.outcome,
            redirect: await this.shopperRedirect(result.order, result.attempt, returnUrls),
        };
    }

    /**
     * Apply an adapter verify result to a locked attempt + order. The single place a payment
     * becomes `verified` (order → processing) or `failed` (order → failed, stock released by the
     * state machine). `pending` leaves both untouched for reconcile.
     */
    private async applyVerifyResult(args: {
        attempt: PaymentAttempt;
        order: Order;
        trx: TransactionClientContract;
        verifyResult: VerifyResult;
        gatewayCode: string;
        source: "callback" | "webhook" | "reconcile";
    }): Promise<VerifyOutcome> {
        const { attempt, order, trx, verifyResult, gatewayCode, source } = args;
        const priorPayload = (attempt.gatewayPayload as Record<string, unknown>) ?? {};

        if (!verifyResult.ok && verifyResult.pending) {
            attempt.useTransaction(trx);
            attempt.errorCode = verifyResult.error_code;
            attempt.errorMessage = verifyResult.error_message;
            attempt.gatewayPayload = { ...priorPayload, last_verify: verifyResult.payload, last_verify_source: source };
            await attempt.save();
            logger.info(
                { gateway: gatewayCode, attempt_id: Number(attempt.id), code: verifyResult.error_code, source },
                "payment_verify_pending",
            );
            return "pending";
        }

        /**
         * Amount guard: the PSP echoed a different captured amount than the locked attempt
         * amount. A HIGH-severity tampering signal even when the PSP itself said "paid".
         */
        const amountMismatch =
            verifyResult.ok &&
            verifyResult.amount_minor !== undefined &&
            verifyResult.amount_minor !== Number(attempt.amountMinor);

        if (!verifyResult.ok || amountMismatch) {
            const errorCode = amountMismatch ? "amount_mismatch" : (verifyResult as { error_code: string }).error_code;
            if (errorCode === "amount_mismatch") {
                Sentry.captureMessage("payment_amount_mismatch", {
                    level: "error",
                    tags: { gateway: gatewayCode, order_id: String(order.id), attempt_id: String(attempt.id) },
                    extra: {
                        expected_minor: Number(attempt.amountMinor),
                        received_minor: verifyResult.ok ? verifyResult.amount_minor : undefined,
                    },
                });
            }
            await this.markFailed(attempt, order, trx, {
                errorCode,
                errorMessage: amountMismatch
                    ? `expected ${attempt.amountMinor}, got ${(verifyResult as { amount_minor: number }).amount_minor}`
                    : (verifyResult as { error_message: string }).error_message,
                reason: `payment.${gatewayCode}.${errorCode === "amount_mismatch" ? "amount_mismatch" : "verify_failed"}`,
                payload: { ...priorPayload, ...(verifyResult.payload as Record<string, unknown>) },
            });
            return "failed";
        }

        attempt.useTransaction(trx);
        attempt.status = PaymentAttemptStatus.Verified;
        attempt.gatewayTransactionId = verifyResult.transaction_id;
        attempt.verifiedAt = DateTime.utc();
        attempt.errorCode = null;
        attempt.errorMessage = null;
        attempt.gatewayPayload = {
            ...priorPayload,
            ...(verifyResult.payload as Record<string, unknown>),
            verified_via: source,
            already_verified_at_psp: verifyResult.already_verified ?? false,
        };
        await attempt.save();

        order.useTransaction(trx);
        order.transactionId = verifyResult.transaction_id;
        await order.save();
        if (order.status === OrderStatus.Pending) {
            await orderStateMachine.transition(order, OrderStatus.Processing, { reason: "payment_verified", trx });
        }
        return "verified";
    }

    private async markFailed(
        attempt: PaymentAttempt,
        order: Order,
        trx: TransactionClientContract,
        details: {
            status?: PaymentAttemptStatus.Failed | PaymentAttemptStatus.Cancelled;
            errorCode: string;
            errorMessage?: string;
            reason: string;
            payload: Record<string, unknown>;
        },
    ): Promise<void> {
        attempt.useTransaction(trx);
        attempt.status = details.status ?? PaymentAttemptStatus.Failed;
        attempt.errorCode = details.errorCode;
        attempt.errorMessage = details.errorMessage ?? null;
        attempt.gatewayPayload = details.payload;
        await attempt.save();
        if (order.status === OrderStatus.Pending) {
            await orderStateMachine.transition(order, OrderStatus.Failed, { reason: details.reason, trx });
        }
    }

    /** Post-commit-ish bookkeeping shared by every path that changed an attempt. */
    private async afterTransition(order: Order, attempt: PaymentAttempt, gatewayCode: string): Promise<void> {
        await this.linkLatest(order, attempt);
        recordPaymentAttempt(gatewayCode, attempt.status);
        if (attempt.status === PaymentAttemptStatus.Verified) {
            await emitter.emit("payment:verified", {
                orderId: Number(order.id),
                attemptId: Number(attempt.id),
                transactionId: attempt.gatewayTransactionId ?? "",
            });
        }
        if (attempt.status === PaymentAttemptStatus.Failed || attempt.status === PaymentAttemptStatus.Cancelled) {
            await emitter.emit("payment:failed", {
                order,
                attemptId: Number(attempt.id),
                gatewayCode,
                reason: attempt.errorCode,
            });
        }
    }

    /**
     * Where the shopper lands, from the attempt's current state: the page of the order's own flow when
     * it has one ({@link paymentReturnResolvers}), else the shop's return pages.
     */
    private async shopperRedirect(
        order: Order,
        attempt: PaymentAttempt,
        urls: { success: string; failed: string },
    ): Promise<string> {
        const result = paymentReturn(attempt);
        const resolver = paymentReturnResolvers.get(order.createdVia);
        if (resolver) {
            const own = await this.ownReturnUrl(resolver, order, attempt, result);
            if (own !== null) return own;
        }
        const orderParams = { order_key: order.orderKey ?? undefined, order_number: String(order.orderNumber) };
        if (result.outcome === "success") return attachParams(urls.success, orderParams);
        return attachParams(urls.failed, { ...orderParams, reason: result.reason ?? undefined });
    }

    /** A resolver that fails must not fail a settled payment: the shopper gets the normal page. */
    private async ownReturnUrl(
        resolver: PaymentReturnResolver,
        order: Order,
        attempt: PaymentAttempt,
        result: PaymentReturn,
    ): Promise<string | null> {
        try {
            return await resolver(order, attempt, result);
        } catch (error) {
            logger.error({ err: error, order_id: Number(order.id) }, "payment_return_resolver_failed");
            return null;
        }
    }

    /** Row settings plus the engine-injected `__app_base_url` (see `PspSettings`). */
    private async adapterSettings(gateway: PaymentGateway): Promise<Record<string, unknown>> {
        return { ...(gateway.settings as Record<string, unknown>), __app_base_url: await this.urls.apiBase() };
    }

    private webhookSecret(webhook: { secretEnvKey: string; devFallbackSecret?: string }, devOnly: boolean): string | null {
        const fromEnv = env.get(webhook.secretEnvKey as never) as string | undefined;
        if (fromEnv) return fromEnv;
        return devOnly && webhook.devFallbackSecret ? webhook.devFallbackSecret : null;
    }

    /** The PSP page a stored attempt sent the shopper to, read without a lock; `null` when it has none. */
    async attemptRedirectUrl(attemptId: number): Promise<string | null> {
        const attempt = await PaymentAttempt.query().where("id", attemptId).first();
        return attempt === null ? null : this.redirectUrlFromAttemptPayload(attempt);
    }

    private redirectUrlFromAttemptPayload(attempt: PaymentAttempt): string | null {
        const payload = attempt.gatewayPayload as Record<string, unknown> | null;
        const value = payload?.redirect_url ?? null;
        return typeof value === "string" ? value : null;
    }

    private async linkLatest(order: Order, attempt: PaymentAttempt): Promise<void> {
        if (!order || !attempt?.id) return;
        order.lastPaymentAttemptId = attempt.id;
        await order.save();
    }
}

/** What the attempt's current state means for the shopper coming back from the PSP. */
function paymentReturn(attempt: PaymentAttempt): PaymentReturn {
    if (attempt.status === PaymentAttemptStatus.Verified || attempt.status === PaymentAttemptStatus.Refunded) {
        return { outcome: "success", reason: null };
    }
    if (attempt.status === PaymentAttemptStatus.AwaitingCallback) return { outcome: "pending", reason: "verify_pending" };
    return { outcome: "failed", reason: attempt.errorCode ?? "verify_failed" };
}

/** Stable `reason` for an `init` failure — also the `payments.reasons.*` i18n key. */
function initErrorReason(error: unknown): string {
    if (error instanceof PspTransportError) return error.errorCode;
    if (error instanceof PspRequestRejectedError) {
        return error.errorCode === "gateway_sandbox_in_production" ? error.errorCode : "psp_rejected";
    }
    if (error instanceof AmountNotRepresentableError) return error.errorCode;
    if (error instanceof GatewayNotImplementedException) return "gateway_not_implemented";
    return "gateway_error";
}

/** Sets query params on an absolute URL, falling back to string concatenation for relative ones. */
function attachParams(url: string, params: Record<string, string | undefined>): string {
    try {
        const u = new URL(url);
        for (const [key, value] of Object.entries(params))
            if (value !== undefined && value !== "") u.searchParams.set(key, value);
        return u.toString();
    } catch {
        const query = Object.entries(params)
            .filter(([, value]) => value !== undefined && value !== "")
            .map(([key, value]) => `${key}=${encodeURIComponent(value!)}`)
            .join("&");
        return query ? `${url}${url.includes("?") ? "&" : "?"}${query}` : url;
    }
}

export const paymentService = new PaymentService();

declare module "@adonisjs/core/types" {
    interface EventsList {
        "payment:verified": { orderId: number; attemptId: number; transactionId: string };
        /** A started payment ended without money. May repeat for one attempt; never sent for an `init` failure. */
        "payment:failed": { order: Order; attemptId: number; gatewayCode: string; reason: string | null };
    }
}
