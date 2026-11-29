import { readSetting } from "#services/payments/psp_provider";
import type {
    PspAmountUnit,
    PspCallbackInput,
    PspCallContext,
    PspCreatePaymentRequest,
    PspCreatePaymentResult,
    PspParsedCallback,
    PspProvider,
    PspProviderMetadata,
    PspRefundRequest,
    PspRefundResult,
    PspSettings,
    PspVerifyRequest,
    PspVerifyResult,
} from "#services/payments/psp_provider";

/**
 * NextPay direct gateway — implemented from the official docs (https://nextpay.org/nx/docs,
 * fetched 2026-11-29) and **not verified**: NextPay publishes no test key or sandbox. A live
 * probe confirmed the endpoints accept JSON (`api_key` read from the body): the docs' example key
 * answers `-39` ("api key does not exist"). Stays `stub` until a merchant key passes
 * `node ace payments:sandbox-check nextpay` (which then moves real money — refund it with
 * `refund_request`).
 *
 *   POST https://nextpay.org/nx/gateway/token  { api_key, order_id, amount, callback_uri, currency, customer_phone, payer_desc }
 *        → { code: -1, trans_id }                         (`-1` = token issued)
 *   GET  https://nextpay.org/nx/gateway/payment/{trans_id}
 *   GET  callback_uri?trans_id=…&order_id=…&amount=…        (no success flag — always verify)
 *   POST https://nextpay.org/nx/gateway/verify { api_key, trans_id, amount, currency }
 *        → { code: 0, amount, order_id, card_holder, Shaparak_Ref_Id, … }   (`0` = paid)
 *   POST …/verify + refund_request: "yes_money_back" → { code: -90 } (full refund, ≤ 20 min after verify)
 *
 * `currency: "IRR"` switches both calls to Rial (default Toman). Codes: `-2` declined, `-3`
 * awaiting bank, `-4` cancelled, `-24` wrong amount, `-25` already done, `-37`/`-38` unknown
 * transaction, `-91`…`-94` refund failures. No inquiry endpoint is used (verify doubles as one).
 */
export class NextpayProvider implements PspProvider {
    readonly metadata: PspProviderMetadata = {
        code: "nextpay",
        displayName: { fa: "نکست‌پی", en: "NextPay" },
        status: "stub",
        amountUnit: "toman",
        capabilities: { refunds: true, partialRefunds: false, inquiry: false, webhook: false },
        docsUrl: "https://nextpay.org/nx/docs",
        settings: [
            { key: "api_key", type: "secret", required: true, label: { fa: "کلید API", en: "API key" } },
            {
                key: "amount_unit",
                type: "select",
                default: "toman",
                label: { fa: "واحد مبلغ ارسالی", en: "Amount unit sent to the PSP" },
                options: [
                    { value: "toman", label: { fa: "تومان (IRT)", en: "Toman (IRT)" } },
                    { value: "rial", label: { fa: "ریال (IRR)", en: "Rial (IRR)" } },
                ],
            },
        ],
    };

    private readonly base = "https://nextpay.org/nx/gateway";

    amountUnit(settings: PspSettings): PspAmountUnit {
        return readSetting(this, settings, "amount_unit") === "rial" ? "rial" : "toman";
    }

    async createPayment(request: PspCreatePaymentRequest, ctx: PspCallContext): Promise<PspCreatePaymentResult> {
        const body: Record<string, unknown> = {
            api_key: readSetting(this, ctx.settings, "api_key"),
            order_id: request.attemptRef,
            amount: request.amount,
            currency: request.amountUnit === "rial" ? "IRR" : "IRT",
            callback_uri: request.callbackUrl,
            payer_desc: request.description.slice(0, 150),
        };
        if (request.mobile) body.customer_phone = request.mobile;
        const response = await ctx.http.postJson(`${this.base}/token`, body, { idempotent: false });
        const data = record(response.body);
        if (Number(data.code) === -1 && typeof data.trans_id === "string" && data.trans_id !== "") {
            return {
                ok: true,
                authority: data.trans_id,
                redirectUrl: `${this.base}/payment/${encodeURIComponent(data.trans_id)}`,
                raw: response.body,
            };
        }
        return {
            ok: false,
            code: `psp_${data.code ?? response.status}`,
            message: `NextPay token code ${String(data.code)}`,
            raw: response.body,
        };
    }

    /** The return hop carries no success flag; a present `trans_id` is treated as "ok" and verify decides. */
    parseCallback(input: PspCallbackInput, _settings: PspSettings): PspParsedCallback {
        const source = { ...input.body, ...input.query };
        const transId = typeof source.trans_id === "string" && source.trans_id !== "" ? source.trans_id : null;
        return {
            authority: transId,
            status: transId ? "ok" : "failed",
            raw: { trans_id: transId, order_id: source.order_id ?? null, amount: source.amount ?? null },
        };
    }

    async verifyPayment(request: PspVerifyRequest, ctx: PspCallContext): Promise<PspVerifyResult> {
        const response = await ctx.http.postJson(
            `${this.base}/verify`,
            {
                api_key: readSetting(this, ctx.settings, "api_key"),
                trans_id: request.authority,
                amount: request.amount,
                currency: request.amountUnit === "rial" ? "IRR" : "IRT",
            },
            { idempotent: true },
        );
        const data = record(response.body);
        const code = Number(data.code);
        const result: PspVerifyResult = {
            status: mapNextpayVerify(code),
            providerCode: String(data.code ?? ""),
            raw: response.body,
        };
        if (result.status === "paid") {
            if (data.Shaparak_Ref_Id !== undefined && data.Shaparak_Ref_Id !== null && data.Shaparak_Ref_Id !== "")
                result.referenceId = String(data.Shaparak_Ref_Id);
            if (typeof data.card_holder === "string") result.cardPanMasked = data.card_holder;
            const amount = Number(data.amount);
            if (Number.isFinite(amount)) result.amount = amount;
        }
        return result;
    }

    async refund(request: PspRefundRequest, ctx: PspCallContext): Promise<PspRefundResult> {
        const response = await ctx.http.postJson(
            `${this.base}/verify`,
            {
                api_key: readSetting(this, ctx.settings, "api_key"),
                trans_id: request.authority,
                amount: request.amount,
                currency: request.amountUnit === "rial" ? "IRR" : "IRT",
                refund_request: "yes_money_back",
            },
            { idempotent: false },
        );
        const data = record(response.body);
        const code = Number(data.code);
        if (code === -90)
            return {
                status: "refunded",
                refundId: `nextpay-refund:${request.authority}`,
                providerCode: "-90",
                raw: response.body,
            };
        return {
            status: "failed",
            errorCode: code === -93 ? "refund_insufficient_balance" : undefined,
            providerCode: String(data.code ?? response.status),
            message: `NextPay refund code ${String(data.code)}`,
            raw: response.body,
        };
    }
}

function mapNextpayVerify(code: number): PspVerifyResult["status"] {
    if (code === 0) return "paid";
    if (code === -3 || code === -1) return "pending";
    if (code === -24) return "amount_mismatch";
    if (code === -2 || code === -4 || code === -25) return "failed";
    if (code === -37 || code === -38 || code === -34) return "not_found";
    return "error";
}

function record(body: unknown): Record<string, unknown> {
    return (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
}

export const nextpayProvider = new NextpayProvider();
