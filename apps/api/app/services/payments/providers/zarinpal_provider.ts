import type {
    PspAmountUnit,
    PspCallbackInput,
    PspCallContext,
    PspCreatePaymentRequest,
    PspCreatePaymentResult,
    PspInquiryResult,
    PspParsedCallback,
    PspProvider,
    PspProviderMetadata,
    PspSettings,
    PspVerifyRequest,
    PspVerifyResult,
    PspVerifyStatus,
} from "#services/payments/psp_provider";
import { readBooleanSetting, readSetting } from "#services/payments/psp_provider";

/**
 * ZarinPal Payment Gateway v4 (REST/JSON) — the reference implementation of {@link PspProvider}.
 * Wire format per the public docs (https://www.zarinpal.com/docs/paymentGateway/):
 *
 *   POST {base}/v4/payment/request.json  { merchant_id, amount, currency, callback_url, description, metadata }
 *        → { data: { code: 100, message, authority, fee_type, fee }, errors: [] }
 *   GET  {base}/StartPay/{authority}      (shopper's browser)
 *   GET  callback_url?Authority=…&Status=OK|NOK
 *   POST {base}/v4/payment/verify.json   { merchant_id, amount, authority }
 *        → { data: { code: 100 | 101, ref_id, card_pan, card_hash, fee_type, fee }, errors: [] }
 *   POST {base}/v4/payment/inquiry.json  { merchant_id, authority } → { data: { code: 100, status } }
 *
 * Errors arrive as `{ data: [], errors: { code, message, validations } }`. Codes used here:
 * `-9` validation, `-10`/`-11` terminal invalid / inactive, `-50` amount mismatch, `-51` not paid,
 * `-53` authority belongs to another merchant, `-54` invalid authority, `101` already verified.
 *
 * Uncertain (verify against the sandbox before flipping `status` to `live`):
 * - production host — docs have moved between `api.zarinpal.com` and `payment.zarinpal.com`; the
 *   base URL is a setting so either works without a code change;
 * - the HTTP status ZarinPal uses for business errors (both 2xx and 4xx bodies are parsed);
 * - `inquiry.json` status vocabulary beyond `PAID` / `VERIFIED` / `IN_BANK` / `FAILED` / `REVERSED`;
 * - refunds go through ZarinPal's separate GraphQL API with an access token — not implemented.
 *
 * The mock PSP speaks this exact dialect, so the full checkout suite exercises this class over
 * real HTTP (see `MockPspProvider`, which extends it).
 */
export class ZarinpalProvider implements PspProvider {
    readonly metadata: PspProviderMetadata = {
        code: "zarinpal",
        displayName: { fa: "زرین‌پال", en: "ZarinPal" },
        status: "stub",
        amountUnit: "rial",
        capabilities: { refunds: false, partialRefunds: false, inquiry: true, webhook: false },
        docsUrl: "https://www.zarinpal.com/docs/paymentGateway/",
        settings: [
            {
                key: "merchant_id",
                type: "secret",
                required: true,
                label: { fa: "مرچنت کد (Merchant ID)", en: "Merchant ID" },
                help: { fa: "شناسه ۳۶ کاراکتری درگاه از پنل زرین‌پال.", en: "36-character terminal id from the ZarinPal panel." },
            },
            {
                key: "sandbox",
                type: "boolean",
                default: false,
                label: { fa: "حالت Sandbox", en: "Sandbox mode" },
                help: { fa: "درخواست‌ها به sandbox.zarinpal.com ارسال می‌شوند.", en: "Send requests to sandbox.zarinpal.com." },
            },
            {
                key: "api_base_url",
                type: "url",
                label: { fa: "آدرس پایه API (اختیاری)", en: "API base URL (optional)" },
                help: {
                    fa: "خالی = آدرس رسمی. برای تست می‌توانید به درگاه آزمایشی اشاره کنید.",
                    en: "Empty = official host. Point it at the mock PSP to test locally.",
                },
            },
            {
                key: "amount_unit",
                type: "select",
                default: "rial",
                label: { fa: "واحد مبلغ ارسالی", en: "Amount unit sent to the PSP" },
                options: [
                    { value: "rial", label: { fa: "ریال (IRR)", en: "Rial (IRR)" } },
                    { value: "toman", label: { fa: "تومان (IRT)", en: "Toman (IRT)" } },
                ],
            },
        ],
    };

    amountUnit(settings: PspSettings): PspAmountUnit {
        return readSetting(this, settings, "amount_unit") === "toman" ? "toman" : "rial";
    }

    /** `{base}` for every endpoint, without a trailing slash (e.g. `https://payment.zarinpal.com/pg`). */
    protected baseUrl(settings: PspSettings): string {
        const override = readSetting(this, settings, "api_base_url");
        if (override) return override.replace(/\/+$/, "");
        return readBooleanSetting(this, settings, "sandbox")
            ? "https://sandbox.zarinpal.com/pg"
            : "https://payment.zarinpal.com/pg";
    }

    /** Hook for subclasses (the mock appends failure-injection query params). */
    protected endpoint(settings: PspSettings, path: string): string {
        return `${this.baseUrl(settings)}${path}`;
    }

    /** Hook for subclasses to add request fields. ZarinPal itself only takes `mobile` / `email` / `order_id`. */
    protected requestMetadata(request: PspCreatePaymentRequest, _settings: PspSettings): Record<string, unknown> {
        const metadata: Record<string, unknown> = { order_id: request.orderRef };
        if (request.mobile) metadata.mobile = request.mobile;
        if (request.email) metadata.email = request.email;
        return metadata;
    }

    async createPayment(request: PspCreatePaymentRequest, ctx: PspCallContext): Promise<PspCreatePaymentResult> {
        const response = await ctx.http.postJson(
            this.endpoint(ctx.settings, "/v4/payment/request.json"),
            {
                merchant_id: readSetting(this, ctx.settings, "merchant_id"),
                amount: request.amount,
                currency: request.amountUnit === "toman" ? "IRT" : "IRR",
                callback_url: request.callbackUrl,
                description: request.description,
                metadata: this.requestMetadata(request, ctx.settings),
            },
            { idempotent: false },
        );
        const { data, error } = readEnvelope(response.body);
        if (data && Number(data.code) === 100 && typeof data.authority === "string") {
            return {
                ok: true,
                authority: data.authority,
                redirectUrl: `${this.baseUrl(ctx.settings)}/StartPay/${encodeURIComponent(data.authority)}`,
                raw: response.body,
            };
        }
        return {
            ok: false,
            code: `psp_${error?.code ?? data?.code ?? response.status}`,
            message: String(error?.message ?? data?.message ?? "request rejected"),
            raw: response.body,
        };
    }

    parseCallback(input: PspCallbackInput, _settings: PspSettings): PspParsedCallback {
        const source = { ...input.body, ...input.query };
        const authority = typeof source.Authority === "string" && source.Authority !== "" ? source.Authority : null;
        const status = String(source.Status ?? "").toUpperCase() === "OK" ? "ok" : "failed";
        return { authority, status, raw: { Authority: authority, Status: source.Status ?? null } };
    }

    async verifyPayment(request: PspVerifyRequest, ctx: PspCallContext): Promise<PspVerifyResult> {
        const response = await ctx.http.postJson(
            this.endpoint(ctx.settings, "/v4/payment/verify.json"),
            { merchant_id: readSetting(this, ctx.settings, "merchant_id"), amount: request.amount, authority: request.authority },
            { idempotent: true },
        );
        const { data, error } = readEnvelope(response.body);
        const code = Number(data?.code ?? error?.code ?? Number.NaN);
        const status = this.mapVerifyCode(code);
        const result: PspVerifyResult = {
            status,
            providerCode: Number.isFinite(code) ? String(code) : undefined,
            message: String(data?.message ?? error?.message ?? ""),
            raw: response.body,
        };
        if (data && (status === "paid" || status === "already_verified")) {
            if (data.ref_id !== undefined && data.ref_id !== null) result.referenceId = String(data.ref_id);
            if (typeof data.card_pan === "string") result.cardPanMasked = data.card_pan;
            if (typeof data.card_hash === "string") result.cardHash = data.card_hash;
            if (typeof data.fee === "number") result.fee = data.fee;
        }
        return result;
    }

    /** ZarinPal verify code → engine status. Subclasses extend it (the mock adds a "bank processing" code). */
    protected mapVerifyCode(code: number): PspVerifyStatus {
        if (code === 100) return "paid";
        if (code === 101) return "already_verified";
        if (code === -50) return "amount_mismatch";
        if (code === -51) return "failed";
        if (code === -54) return "not_found";
        return "error";
    }

    async inquire(request: { authority: string }, ctx: PspCallContext): Promise<PspInquiryResult> {
        const response = await ctx.http.postJson(
            this.endpoint(ctx.settings, "/v4/payment/inquiry.json"),
            { merchant_id: readSetting(this, ctx.settings, "merchant_id"), authority: request.authority },
            { idempotent: true },
        );
        const { data, error } = readEnvelope(response.body);
        if (!data) {
            return {
                status: Number(error?.code) === -54 ? "not_found" : "unknown",
                providerCode: String(error?.code ?? ""),
                raw: response.body,
            };
        }
        const map: Record<string, PspInquiryResult["status"]> = {
            VERIFIED: "verified",
            PAID: "paid",
            IN_BANK: "pending",
            FAILED: "failed",
            REVERSED: "reversed",
        };
        return {
            status: map[String(data.status ?? "").toUpperCase()] ?? "unknown",
            providerCode: String(data.code ?? ""),
            raw: response.body,
        };
    }
}

interface Envelope {
    data: Record<string, unknown> | null;
    error: { code?: unknown; message?: unknown } | null;
}

/** `data` is an object on success and `[]` on error; `errors` is the mirror image. */
function readEnvelope(body: unknown): Envelope {
    const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const data =
        record.data && typeof record.data === "object" && !Array.isArray(record.data)
            ? (record.data as Record<string, unknown>)
            : null;
    const error =
        record.errors && typeof record.errors === "object" && !Array.isArray(record.errors)
            ? (record.errors as { code?: unknown; message?: unknown })
            : null;
    return { data, error };
}

export const zarinpalProvider = new ZarinpalProvider();
