import { readBooleanSetting, readSetting } from "#services/payments/psp_provider";
import type {
    PspCallbackInput,
    PspCallContext,
    PspCreatePaymentRequest,
    PspCreatePaymentResult,
    PspParsedCallback,
    PspProvider,
    PspProviderMetadata,
    PspSettings,
    PspVerifyRequest,
    PspVerifyResult,
} from "#services/payments/psp_provider";

/** The documented test API key: requests succeed without a merchant account. */
export const PAYIR_SANDBOX_API_KEY = "test";

/**
 * Pay.ir gateway v1 (JSON, amounts in Rial, minimum 10,000) — implemented from the official docs
 * (docs.pay.ir/gateway, read via the Internet Archive snapshot of 2022-08-23) and **not
 * verified**: on 2026-11-29 `pay.ir` does not resolve outside Iran (public resolvers answer
 * SERVFAIL, "No Reachable Authority"), and the docs list error `-25` "service unavailable in your
 * country". The sandbox is the documented `api: "test"` key. Stays `stub` until a round trip
 * from an Iranian network passes (`node ace payments:sandbox-check payir`).
 *
 *   POST https://pay.ir/pg/send   { api, amount, redirect, mobile, factorNumber, description } → 200 { status: 1, token }
 *   GET  https://pay.ir/pg/{token}
 *   GET  redirect?status=1|0&token=…
 *   POST https://pay.ir/pg/verify { api, token } → 200 { status: 1, amount, transId, factorNumber, cardNumber, message }
 *   errors → 422 { status: 0, errorCode, errorMessage } (`-15` unpaid, `-6` duplicate/used, `-7` bad token, `-9` expired)
 *
 * Verify answers success on every repeat (no "already verified" code), so a second verify is
 * `paid` again — the engine's attempt row already makes that idempotent. No inquiry or refund API.
 */
export class PayirProvider implements PspProvider {
    readonly metadata: PspProviderMetadata = {
        code: "payir",
        displayName: { fa: "پی‌دات‌آی‌آر", en: "Pay.ir" },
        status: "stub",
        amountUnit: "rial",
        capabilities: { refunds: false, partialRefunds: false, inquiry: false, webhook: false },
        docsUrl: "https://docs.pay.ir/gateway/",
        settings: [
            { key: "api_key", type: "secret", required: true, label: { fa: "کلید API", en: "API key" } },
            {
                key: "sandbox",
                type: "boolean",
                default: false,
                label: { fa: "حالت Sandbox", en: "Sandbox mode" },
                help: {
                    fa: "از کلید آزمایشی test استفاده می‌شود و پولی جابه‌جا نمی‌شود. در محیط production پذیرفته نمی‌شود.",
                    en: "Uses Pay.ir's `test` API key; no money moves. Refused in production.",
                },
            },
        ],
    };

    private readonly base = "https://pay.ir/pg";

    isSandbox(settings: PspSettings): boolean {
        return readBooleanSetting(this, settings, "sandbox");
    }

    private apiKey(settings: PspSettings): string {
        return this.isSandbox(settings) ? PAYIR_SANDBOX_API_KEY : readSetting(this, settings, "api_key");
    }

    async createPayment(request: PspCreatePaymentRequest, ctx: PspCallContext): Promise<PspCreatePaymentResult> {
        const body: Record<string, unknown> = {
            api: this.apiKey(ctx.settings),
            amount: request.amount,
            redirect: request.callbackUrl,
            factorNumber: request.orderRef,
            description: request.description.slice(0, 255),
        };
        if (request.mobile) body.mobile = request.mobile;
        const response = await ctx.http.postJson(`${this.base}/send`, body, { idempotent: false });
        const data = record(response.body);
        if (Number(data.status) === 1 && typeof data.token === "string") {
            return {
                ok: true,
                authority: data.token,
                redirectUrl: `${this.base}/${encodeURIComponent(data.token)}`,
                raw: response.body,
            };
        }
        return {
            ok: false,
            code: `psp_${data.errorCode ?? response.status}`,
            message: String(data.errorMessage ?? "request rejected"),
            raw: response.body,
        };
    }

    parseCallback(input: PspCallbackInput, _settings: PspSettings): PspParsedCallback {
        const source = { ...input.body, ...input.query };
        const token = typeof source.token === "string" && source.token !== "" ? source.token : null;
        return {
            authority: token,
            status: String(source.status ?? "") === "1" ? "ok" : "failed",
            raw: { token, status: source.status ?? null },
        };
    }

    async verifyPayment(request: PspVerifyRequest, ctx: PspCallContext): Promise<PspVerifyResult> {
        const response = await ctx.http.postJson(
            `${this.base}/verify`,
            { api: this.apiKey(ctx.settings), token: request.authority },
            { idempotent: true },
        );
        const data = record(response.body);
        if (Number(data.status) === 1) {
            const result: PspVerifyResult = {
                status: "paid",
                providerCode: "1",
                message: String(data.message ?? ""),
                raw: response.body,
            };
            if (data.transId !== undefined && data.transId !== null) result.referenceId = String(data.transId);
            if (typeof data.cardNumber === "string") result.cardPanMasked = data.cardNumber;
            const amount = Number(data.amount);
            if (Number.isFinite(amount)) result.amount = amount;
            return result;
        }
        const code = Number(data.errorCode);
        return {
            status: code === -15 || code === -9 || code === -5 ? "failed" : code === -7 ? "not_found" : "error",
            providerCode: data.errorCode === undefined ? String(response.status) : String(data.errorCode),
            message: String(data.errorMessage ?? ""),
            raw: response.body,
        };
    }
}

function record(body: unknown): Record<string, unknown> {
    return (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
}

export const payirProvider = new PayirProvider();
