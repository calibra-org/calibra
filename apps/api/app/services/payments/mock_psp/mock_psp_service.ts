import logger from "@adonisjs/core/services/logger";
import { randomBytes, randomInt } from "node:crypto";

import {
    MOCK_PSP_DEV_WEBHOOK_SECRET,
    MOCK_PSP_PENDING_CODE,
    MOCK_PSP_SIGNATURE_HEADER,
} from "#services/payments/providers/mock_provider";
import { signHmacSha256 } from "#services/payments/psp_signature";
import env from "#start/env";

/**
 * The mock PSP's server side — a stand-in for a real Iranian PSP, reached over HTTP exactly like
 * one. It speaks the ZarinPal v4 dialect (request / StartPay / verify / inquiry) plus a refund
 * extension, keeps its payments in process memory (dev/test only; survives HMR via `globalThis`),
 * and never touches the merchant database — the merchant learns everything through the same
 * callbacks, verify responses and signed notifications it would get from a real PSP.
 *
 * Mounted only outside production (see `shouldMountMockPsp`).
 */

/** Outcomes the hosted page offers. */
export const MOCK_OUTCOMES = [
    "success",
    "success_delayed",
    "cancel",
    "insufficient_funds",
    "card_blocked",
    "wrong_pin",
    "bank_timeout",
    "duplicate_callback",
] as const;
export type MockOutcome = (typeof MOCK_OUTCOMES)[number];

export type MockPaymentState = "created" | "paid" | "verified" | "failed" | "cancelled";

export interface MockPayment {
    authority: string;
    merchantId: string;
    merchantName: string;
    amount: number;
    currency: "IRR" | "IRT";
    callbackUrl: string;
    description: string;
    orderId: string | null;
    mobile: string | null;
    email: string | null;
    webhookUrl: string | null;
    createdAt: number;
    expiresAt: number;
    state: MockPaymentState;
    outcome: MockOutcome | null;
    /** Bank-side reason for a failed payment (shown on the page, reported by inquiry). */
    failureReason: string | null;
    /** Delayed-verify: verify answers "still settling" until this epoch ms. */
    settleAt: number | null;
    refId: number | null;
    cardPan: string;
    cardHash: string;
    fee: number;
    verifyCalls: number;
    callbackDeliveries: number;
    refunds: Array<{ refundId: string; amount: number; at: string }>;
}

/** Per-process store, pinned on `globalThis` so HMR reloads of this module don't drop live payments. */
const STORE_KEY = Symbol.for("calibra.mockPsp.store");
const globalRef = globalThis as unknown as Record<symbol, Map<string, MockPayment> | undefined>;
const store: Map<string, MockPayment> = globalRef[STORE_KEY] ?? new Map();
globalRef[STORE_KEY] = store;

/** Hard cap so a long-running dev server doesn't grow without bound. */
const MAX_PAYMENTS = 5_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Test cards the page "charges"; the masked form matches what PSPs return (`603799******1234`). */
const TEST_CARDS = ["6037997599991234", "6219861034529007", "5022291077777777", "6104337912345678"];

export interface MockHttpResult {
    status: number;
    body: Record<string, unknown>;
}

function ok(data: Record<string, unknown>): MockHttpResult {
    return { status: 200, body: { data, errors: [] } };
}

function fail(status: number, code: number, message: string, validations?: Array<Record<string, string>>): MockHttpResult {
    return { status, body: { data: [], errors: { code, message, validations: validations ?? [] } } };
}

function newAuthority(): string {
    let digits = "";
    while (digits.length < 35) digits += String(randomInt(0, 10));
    return `A${digits}`;
}

function maskPan(pan: string): string {
    return `${pan.slice(0, 6)}******${pan.slice(-4)}`;
}

function minimumAmount(currency: "IRR" | "IRT"): number {
    return currency === "IRT" ? 1_000 : 10_000;
}

export function findPayment(authority: string): MockPayment | undefined {
    return store.get(authority);
}

export function listPayments(limit = 50): MockPayment[] {
    return [...store.values()].slice(-limit).reverse();
}

/** `POST /pg/v4/payment/request.json` */
export function createPayment(body: Record<string, unknown>): MockHttpResult {
    const merchantId = String(body.merchant_id ?? "");
    const amount = Number(body.amount);
    const currency = body.currency === "IRT" ? "IRT" : "IRR";
    const callbackUrl = String(body.callback_url ?? "");
    const description = String(body.description ?? "");
    const validations: Array<Record<string, string>> = [];
    if (!UUID_RE.test(merchantId)) return fail(401, -10, "Terminal is not valid, please check merchant_id or ip address.");
    if (!Number.isInteger(amount) || amount < minimumAmount(currency)) {
        validations.push({ amount: `The amount must be at least ${minimumAmount(currency)} ${currency}.` });
    }
    if (!/^https?:\/\//.test(callbackUrl)) validations.push({ callback_url: "The callback url format is invalid." });
    if (!description) validations.push({ description: "The description field is required." });
    if (validations.length > 0) return fail(422, -9, "The input params invalid, validation error.", validations);

    const metadata = (body.metadata && typeof body.metadata === "object" ? body.metadata : {}) as Record<string, unknown>;
    const expiryMinutes = Math.min(Math.max(Number(metadata.expiry_minutes) || 15, 1), 120);
    const pan = TEST_CARDS[randomInt(0, TEST_CARDS.length)];
    const payment: MockPayment = {
        authority: newAuthority(),
        merchantId,
        merchantName:
            typeof metadata.merchant_name === "string" && metadata.merchant_name ? metadata.merchant_name : "فروشگاه آزمایشی",
        amount,
        currency,
        callbackUrl,
        description,
        orderId: metadata.order_id === undefined ? null : String(metadata.order_id),
        mobile: typeof metadata.mobile === "string" ? metadata.mobile : null,
        email: typeof metadata.email === "string" ? metadata.email : null,
        webhookUrl: typeof metadata.webhook_url === "string" ? metadata.webhook_url : null,
        createdAt: Date.now(),
        expiresAt: Date.now() + expiryMinutes * 60_000,
        state: "created",
        outcome: null,
        failureReason: null,
        settleAt: null,
        refId: null,
        cardPan: maskPan(pan),
        cardHash: randomBytes(32).toString("hex").toUpperCase(),
        fee: Math.round(amount * 0.01),
        verifyCalls: 0,
        callbackDeliveries: 0,
        refunds: [],
    };
    if (store.size >= MAX_PAYMENTS) store.delete(store.keys().next().value!);
    store.set(payment.authority, payment);
    return ok({ code: 100, message: "Success", authority: payment.authority, fee_type: "Merchant", fee: payment.fee });
}

/** The bank-side failure copy per outcome (Persian, shown on the page after the click). */
const FAILURE_REASONS: Partial<Record<MockOutcome, string>> = {
    cancel: "انصراف توسط کاربر",
    insufficient_funds: "موجودی کافی نیست",
    card_blocked: "کارت مسدود است",
    wrong_pin: "رمز دوم یا کد OTP نادرست است",
};

export interface OutcomeResult {
    /** Where to send the shopper; `null` for bank_timeout (no callback ever). */
    redirect: string | null;
    payment: MockPayment;
}

/** Callback URL with the ZarinPal return params appended. */
export function callbackUrlFor(payment: MockPayment): string {
    const url = new URL(payment.callbackUrl);
    url.searchParams.set("Authority", payment.authority);
    url.searchParams.set("Status", payment.state === "paid" || payment.state === "verified" ? "OK" : "NOK");
    return url.toString();
}

/**
 * Apply the shopper's choice on the hosted page. Paid outcomes capture the full amount; the
 * delayed variant makes verify answer "still settling" for `delaySeconds`. `bank_timeout` leaves
 * the payment captured with no callback (the shopper never comes back — reconcile must find it).
 * `duplicate_callback` delivers the callback server-side once before the browser's own redirect.
 * When the merchant asked for notifications, a signed webhook is sent before the redirect.
 */
export async function applyOutcome(payment: MockPayment, outcome: MockOutcome, delaySeconds = 30): Promise<OutcomeResult> {
    if (payment.state !== "created") return { redirect: callbackUrlFor(payment), payment };
    payment.outcome = outcome;
    if (
        outcome === "success" ||
        outcome === "success_delayed" ||
        outcome === "bank_timeout" ||
        outcome === "duplicate_callback"
    ) {
        payment.state = "paid";
        if (outcome === "success_delayed") payment.settleAt = Date.now() + Math.max(1, Math.min(delaySeconds, 3600)) * 1000;
    } else {
        payment.state = outcome === "cancel" ? "cancelled" : "failed";
        payment.failureReason = FAILURE_REASONS[outcome] ?? null;
    }

    if (outcome === "bank_timeout") return { redirect: null, payment };

    await sendWebhook(payment);

    const redirect = callbackUrlFor(payment);
    if (outcome === "duplicate_callback") {
        payment.callbackDeliveries += 1;
        try {
            await fetch(redirect, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
        } catch (error) {
            logger.warn({ authority: payment.authority, err: String(error) }, "mock_psp_duplicate_callback_failed");
        }
    }
    payment.callbackDeliveries += 1;
    return { redirect, payment };
}

/** Expired, never-acted payment: the page sends the shopper back with `Status=NOK`. */
export function expire(payment: MockPayment): string {
    if (payment.state === "created") {
        payment.state = "failed";
        payment.failureReason = "مهلت پرداخت به پایان رسید";
    }
    return callbackUrlFor(payment);
}

async function sendWebhook(payment: MockPayment): Promise<void> {
    if (!payment.webhookUrl) return;
    const body = JSON.stringify({
        authority: payment.authority,
        status: payment.state === "paid" ? "PAID" : "FAILED",
        amount: payment.amount,
        currency: payment.currency,
        order_id: payment.orderId,
        sent_at: new Date().toISOString(),
    });
    const secret = (env.get("PAYMENT_WEBHOOK_SECRET_MOCK" as never) as string | undefined) || MOCK_PSP_DEV_WEBHOOK_SECRET;
    try {
        const response = await fetch(payment.webhookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json", [MOCK_PSP_SIGNATURE_HEADER]: signHmacSha256(body, secret) },
            body,
            signal: AbortSignal.timeout(15_000),
        });
        logger.info({ authority: payment.authority, status: response.status }, "mock_psp_webhook_sent");
    } catch (error) {
        logger.warn({ authority: payment.authority, err: String(error) }, "mock_psp_webhook_failed");
    }
}

function lookup(body: Record<string, unknown>): MockPayment | MockHttpResult {
    const merchantId = String(body.merchant_id ?? "");
    const authority = String(body.authority ?? "");
    if (!UUID_RE.test(merchantId)) return fail(401, -10, "Terminal is not valid, please check merchant_id or ip address.");
    if (!authority) return fail(422, -9, "The input params invalid, validation error.", [{ authority: "required" }]);
    const payment = store.get(authority);
    if (!payment) return fail(404, -54, "Invalid authority.");
    if (payment.merchantId !== merchantId) return fail(403, -53, "Session is not this merchant_id session.");
    return payment;
}

/**
 * `POST /pg/v4/payment/verify.json` — first verify of a captured payment → `100` + `ref_id` +
 * masked PAN; again → `101`; wrong amount → `-50`; unpaid / failed / expired → `-51`; still
 * settling (delayed outcome) → mock code `-60`.
 */
export function verifyPayment(body: Record<string, unknown>): MockHttpResult {
    const found = lookup(body);
    if (!("authority" in found)) return found;
    const payment = found;
    payment.verifyCalls += 1;
    const amount = Number(body.amount);
    const receipt = () => ({
        ref_id: payment.refId,
        card_pan: payment.cardPan,
        card_hash: payment.cardHash,
        fee_type: "Merchant",
        fee: payment.fee,
    });
    if (payment.state === "verified") return ok({ code: 101, message: "Verified", ...receipt() });
    if (payment.state !== "paid") return fail(400, -51, "Session is not valid, session is not active paid try.");
    if (payment.settleAt !== null && Date.now() < payment.settleAt) {
        return fail(409, MOCK_PSP_PENDING_CODE, "Mock: the bank is still settling this payment, verify again later.");
    }
    if (amount !== payment.amount) return fail(400, -50, "Session is not valid, amounts values is not the same.");
    payment.state = "verified";
    payment.refId = randomInt(100_000_000, 999_999_999);
    return ok({ code: 100, message: "Paid", ...receipt() });
}

/** `POST /pg/v4/payment/inquiry.json` */
export function inquirePayment(body: Record<string, unknown>): MockHttpResult {
    const found = lookup(body);
    if (!("authority" in found)) return found;
    const payment = found;
    const status = {
        created: Date.now() > payment.expiresAt ? "FAILED" : "IN_BANK",
        paid: "PAID",
        verified: "VERIFIED",
        failed: "FAILED",
        cancelled: "FAILED",
    }[payment.state];
    return ok({ code: 100, message: "Success", status });
}

/** `POST /pg/v4/payment/refund.json` (mock extension) — verified payments only, partial allowed. */
export function refundPayment(body: Record<string, unknown>): MockHttpResult {
    const found = lookup(body);
    if (!("authority" in found)) return found;
    const payment = found;
    if (payment.state !== "verified") return fail(400, -70, "Mock: only verified payments can be refunded.");
    const amount = Number(body.amount);
    const refunded = payment.refunds.reduce((sum, r) => sum + r.amount, 0);
    if (!Number.isInteger(amount) || amount <= 0 || amount + refunded > payment.amount) {
        return fail(400, -71, "Mock: refund amount exceeds the refundable balance.");
    }
    const refundId = `RF${randomInt(100_000_000, 999_999_999)}`;
    payment.refunds.push({ refundId, amount, at: new Date().toISOString() });
    return ok({
        code: 100,
        message: "Refunded",
        refund_id: refundId,
        amount,
        refundable_left: payment.amount - refunded - amount,
    });
}

/** Failure injection: `mock_fail` matching this endpoint → 5xx or a hang past the client's timeout. */
export async function injectFailure(
    endpoint: "request" | "verify" | "inquiry" | "refund",
    query: Record<string, unknown>,
): Promise<MockHttpResult | null> {
    const latency = Math.min(Number(query.mock_latency_ms) || 0, 30_000);
    if (latency > 0) await sleep(latency);
    const mode = String(query.mock_fail ?? "none");
    if (mode === `${endpoint}_5xx`) return { status: 503, body: { message: "Mock: injected upstream failure" } };
    if (mode === `${endpoint}_timeout`) {
        await sleep(Math.min(Number(query.mock_hang_ms) || 11_000, 60_000));
        return { status: 504, body: { message: "Mock: injected timeout" } };
    }
    return null;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
