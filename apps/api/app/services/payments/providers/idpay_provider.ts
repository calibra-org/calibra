import { readBooleanSetting, readSetting } from "#services/payments/psp_provider";
import type {
    PspCallbackInput,
    PspCallContext,
    PspCreatePaymentRequest,
    PspCreatePaymentResult,
    PspInquiryRequest,
    PspInquiryResult,
    PspParsedCallback,
    PspProvider,
    PspProviderMetadata,
    PspSettings,
    PspVerifyRequest,
    PspVerifyResult,
} from "#services/payments/psp_provider";

/**
 * IDPay v1.1 (REST/JSON, amounts in Rial) — implemented from the official docs
 * (idpay.ir/web-service/v1.1, read via the Internet Archive snapshot of 2024-11-04) and **not
 * verified**: on 2026-11-29 `api.idpay.ir` serves a TLS certificate that expired on 2025-05-27,
 * so no client that checks certificates can reach it (IDPay's licence was suspended in 2024).
 * Sandbox mode is the `X-SANDBOX: 1` header, which still requires a real merchant `X-API-KEY` —
 * there is no public test key. Stays `stub` until the service is reachable again.
 *
 *   POST /v1.1/payment         { order_id, amount, callback, name, phone, mail, desc } → 201 { id, link }
 *   callback (POST form or GET, per panel setting): status, track_id, id, order_id[, amount, card_no, hashed_card_no, date]
 *   POST /v1.1/payment/verify  { id, order_id } → 200 { status: 100 | 101, track_id, amount, payment: { track_id, amount, card_no } }
 *   POST /v1.1/payment/inquiry { id, order_id } → 200 { status, track_id, amount, payment, verify }
 *   errors → 4xx { error_code, error_message } (`53` cannot verify, `54` verify window expired, `52` inquiry found nothing)
 *
 * `order_id` is the Calibra attempt id (`attemptRef`) — unique per try, and echoed back to verify.
 * Payment statuses: `1` unpaid, `2` failed, `3` error, `4` blocked, `5` returned to payer,
 * `6` system reversal, `7` cancelled, `8` sent to bank, `10` awaiting verify, `100` verified,
 * `101` already verified, `200` settled. The v1.1 API has no refund endpoint.
 */
export class IdpayProvider implements PspProvider {
    readonly metadata: PspProviderMetadata = {
        code: "idpay",
        displayName: { fa: "آیدی‌پی", en: "IDPay" },
        status: "stub",
        amountUnit: "rial",
        capabilities: { refunds: false, partialRefunds: false, inquiry: true, webhook: false },
        docsUrl: "https://idpay.ir/web-service/v1.1/",
        settings: [
            { key: "api_key", type: "secret", required: true, label: { fa: "کلید API", en: "API key" } },
            {
                key: "sandbox",
                type: "boolean",
                default: false,
                label: { fa: "حالت Sandbox", en: "Sandbox mode" },
                help: {
                    fa: "هدر X-SANDBOX ارسال می‌شود؛ کلید API واقعی همچنان لازم است. در محیط production پذیرفته نمی‌شود.",
                    en: "Sends the X-SANDBOX header; a real API key is still required. Refused in production.",
                },
            },
        ],
    };

    private readonly base = "https://api.idpay.ir/v1.1";

    isSandbox(settings: PspSettings): boolean {
        return readBooleanSetting(this, settings, "sandbox");
    }

    private headers(settings: PspSettings): Record<string, string> {
        return { "X-API-KEY": readSetting(this, settings, "api_key"), "X-SANDBOX": this.isSandbox(settings) ? "1" : "0" };
    }

    async createPayment(request: PspCreatePaymentRequest, ctx: PspCallContext): Promise<PspCreatePaymentResult> {
        const body: Record<string, unknown> = {
            order_id: request.attemptRef,
            amount: request.amount,
            callback: request.callbackUrl,
            desc: request.description.slice(0, 255),
        };
        if (request.mobile) body.phone = request.mobile;
        if (request.email) body.mail = request.email;
        const response = await ctx.http.postJson(`${this.base}/payment`, body, {
            idempotent: false,
            headers: this.headers(ctx.settings),
        });
        const data = record(response.body);
        if (typeof data.id === "string" && typeof data.link === "string") {
            return { ok: true, authority: data.id, redirectUrl: data.link, raw: response.body };
        }
        return {
            ok: false,
            code: `psp_${data.error_code ?? response.status}`,
            message: String(data.error_message ?? "request rejected"),
            raw: response.body,
        };
    }

    parseCallback(input: PspCallbackInput, _settings: PspSettings): PspParsedCallback {
        const source = { ...input.query, ...input.body };
        const id = typeof source.id === "string" && source.id !== "" ? source.id : null;
        const status = Number(source.status);
        return {
            authority: id,
            status: status === 10 || status === 100 || status === 101 ? "ok" : status === 7 ? "cancelled" : "failed",
            raw: { id, status: source.status ?? null, track_id: source.track_id ?? null, order_id: source.order_id ?? null },
        };
    }

    async verifyPayment(request: PspVerifyRequest, ctx: PspCallContext): Promise<PspVerifyResult> {
        const response = await ctx.http.postJson(
            `${this.base}/payment/verify`,
            { id: request.authority, order_id: request.attemptRef ?? "" },
            { idempotent: true, headers: this.headers(ctx.settings) },
        );
        const data = record(response.body);
        if (data.error_code !== undefined) {
            const code = Number(data.error_code);
            return {
                status: code === 53 || code === 54 ? "failed" : "error",
                providerCode: String(data.error_code),
                message: String(data.error_message ?? ""),
                raw: response.body,
            };
        }
        const status = Number(data.status);
        const result: PspVerifyResult = {
            status: status === 100 ? "paid" : status === 101 ? "already_verified" : status === 10 ? "pending" : "failed",
            providerCode: String(data.status ?? ""),
            raw: response.body,
        };
        if (result.status === "paid" || result.status === "already_verified") {
            const payment = record(data.payment);
            const ref = payment.track_id ?? data.track_id;
            if (ref !== undefined && ref !== null) result.referenceId = String(ref);
            if (typeof payment.card_no === "string") result.cardPanMasked = payment.card_no;
            if (typeof payment.hashed_card_no === "string") result.cardHash = payment.hashed_card_no;
            const amount = Number(payment.amount ?? data.amount);
            if (Number.isFinite(amount)) result.amount = amount;
        }
        return result;
    }

    async inquire(request: PspInquiryRequest, ctx: PspCallContext): Promise<PspInquiryResult> {
        const response = await ctx.http.postJson(
            `${this.base}/payment/inquiry`,
            { id: request.authority, order_id: request.attemptRef ?? "" },
            { idempotent: true, headers: this.headers(ctx.settings) },
        );
        const data = record(response.body);
        if (data.error_code !== undefined) {
            return {
                status: Number(data.error_code) === 52 ? "not_found" : "unknown",
                providerCode: String(data.error_code),
                raw: response.body,
            };
        }
        return { status: mapIdpayStatus(Number(data.status)), providerCode: String(data.status ?? ""), raw: response.body };
    }
}

function mapIdpayStatus(status: number): PspInquiryResult["status"] {
    if (status === 100 || status === 101 || status === 200) return "verified";
    if (status === 10) return "paid";
    if (status === 1 || status === 8) return "pending";
    if (status === 5 || status === 6) return "reversed";
    if (status === 2 || status === 3 || status === 4 || status === 7) return "failed";
    return "unknown";
}

function record(body: unknown): Record<string, unknown> {
    return (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
}

export const idpayProvider = new IdpayProvider();
