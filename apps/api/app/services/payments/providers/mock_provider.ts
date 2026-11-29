import { ZarinpalProvider } from "#services/payments/providers/zarinpal_provider";
import { readBooleanSetting, readSetting } from "#services/payments/psp_provider";
import type {
    PspCallContext,
    PspCreatePaymentRequest,
    PspParsedCallback,
    PspProviderMetadata,
    PspRefundRequest,
    PspRefundResult,
    PspSettings,
    PspVerifyStatus,
} from "#services/payments/psp_provider";

/** Header + dev secret the mock PSP signs its server-to-server notifications with. */
export const MOCK_PSP_SIGNATURE_HEADER = "X-Mock-PSP-Signature";
export const MOCK_PSP_DEV_WEBHOOK_SECRET = "calibra-mock-psp-dev-secret";
/** Mock-only verify code: "the bank has not settled yet, retry later". Real ZarinPal has no such code. */
export const MOCK_PSP_PENDING_CODE = -60;

export const MOCK_FAILURE_MODES = [
    "none",
    "request_5xx",
    "request_timeout",
    "verify_5xx",
    "verify_timeout",
    "inquiry_5xx",
    "refund_5xx",
] as const;
export type MockFailureMode = (typeof MOCK_FAILURE_MODES)[number];

/**
 * Talks to the in-repo mock PSP (`/__mock/psp/*`, dev/test only) over real HTTP. The mock speaks
 * the ZarinPal v4 dialect, so this provider IS the ZarinPal provider pointed at another host —
 * every checkout test exercises the production request/verify/inquiry mapping. It adds only the
 * mock's documented extensions:
 *
 * - `refund.json` in place of real ZarinPal's `reverse.json` + GraphQL `AddRefund` pair (one endpoint, partials allowed);
 * - a "bank still settling" verify code ({@link MOCK_PSP_PENDING_CODE}) for the delayed-verify outcome;
 * - an optional HMAC-signed server-to-server notification (`metadata.webhook_url`);
 * - failure injection + latency via `mock_fail` / `mock_latency_ms` query params, driven by settings.
 *
 * `devOnly` — the registry never registers it when `app.inProduction`.
 */
export class MockPspProvider extends ZarinpalProvider {
    override readonly metadata: PspProviderMetadata = {
        code: "mock",
        displayName: { fa: "درگاه آزمایشی", en: "Mock PSP (test)" },
        status: "live",
        devOnly: true,
        amountUnit: "rial",
        capabilities: { refunds: true, partialRefunds: true, inquiry: true, webhook: true },
        webhook: {
            signatureHeader: MOCK_PSP_SIGNATURE_HEADER,
            secretEnvKey: "PAYMENT_WEBHOOK_SECRET_MOCK",
            devFallbackSecret: MOCK_PSP_DEV_WEBHOOK_SECRET,
        },
        settings: [
            {
                key: "merchant_id",
                type: "secret",
                default: "00000000-0000-4000-8000-000000000000",
                label: { fa: "مرچنت کد آزمایشی", en: "Mock merchant ID" },
                help: { fa: "هر UUID معتبر پذیرفته می‌شود.", en: "Any well-formed UUID is accepted." },
            },
            {
                key: "api_base_url",
                type: "url",
                label: { fa: "آدرس درگاه آزمایشی", en: "Mock PSP base URL" },
                help: {
                    fa: "خالی = همین API در مسیر ‎/__mock/psp/pg",
                    en: "Empty = this API under /__mock/psp/pg",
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
            {
                key: "failure_mode",
                type: "select",
                default: "none",
                label: { fa: "شبیه‌سازی خطا", en: "Failure injection" },
                options: MOCK_FAILURE_MODES.map((mode) => ({ value: mode, label: { fa: mode, en: mode } })),
            },
            {
                key: "latency_ms",
                type: "number",
                default: 0,
                label: { fa: "تأخیر پاسخ (میلی‌ثانیه)", en: "Response latency (ms)" },
            },
            {
                key: "timeout_ms",
                type: "number",
                default: 10000,
                label: { fa: "مهلت درخواست (میلی‌ثانیه)", en: "Request timeout (ms)" },
            },
            {
                key: "expiry_minutes",
                type: "number",
                default: 15,
                label: { fa: "مهلت پرداخت (دقیقه)", en: "Payment page expiry (minutes)" },
            },
            {
                key: "webhook_enabled",
                type: "boolean",
                default: false,
                label: { fa: "ارسال اعلان سرور به سرور", en: "Send server-to-server notification" },
            },
        ],
    };

    /** Empty `api_base_url` resolves to this API's own mock route group. */
    protected override baseUrl(settings: PspSettings): string {
        const override = readSetting(this, settings, "api_base_url");
        if (override) return override.replace(/\/+$/, "");
        const self = typeof settings.__app_base_url === "string" ? settings.__app_base_url : "http://localhost:3333";
        return `${self.replace(/\/+$/, "")}/__mock/psp/pg`;
    }

    protected override endpoint(settings: PspSettings, path: string): string {
        const url = new URL(`${this.baseUrl(settings)}${path}`);
        const mode = readSetting(this, settings, "failure_mode");
        if (mode && mode !== "none") {
            url.searchParams.set("mock_fail", mode);
            url.searchParams.set("mock_hang_ms", String(Number(readSetting(this, settings, "timeout_ms") || 10000) + 1000));
        }
        const latency = Number(readSetting(this, settings, "latency_ms"));
        if (latency > 0) url.searchParams.set("mock_latency_ms", String(latency));
        return url.toString();
    }

    protected override requestMetadata(request: PspCreatePaymentRequest, settings: PspSettings): Record<string, unknown> {
        const metadata = super.requestMetadata(request, settings);
        metadata.merchant_name = request.shopName;
        metadata.expiry_minutes = Number(readSetting(this, settings, "expiry_minutes")) || 15;
        if (request.webhookUrl && readBooleanSetting(this, settings, "webhook_enabled"))
            metadata.webhook_url = request.webhookUrl;
        return metadata;
    }

    protected override mapVerifyCode(code: number): PspVerifyStatus {
        if (code === MOCK_PSP_PENDING_CODE) return "pending";
        return super.mapVerifyCode(code);
    }

    async refund(request: PspRefundRequest, ctx: PspCallContext): Promise<PspRefundResult> {
        const response = await ctx.http.postJson(
            this.endpoint(ctx.settings, "/v4/payment/refund.json"),
            {
                merchant_id: readSetting(this, ctx.settings, "merchant_id"),
                authority: request.authority,
                amount: request.amount,
                reason: request.reason ?? "",
            },
            { idempotent: false },
        );
        const body = (response.body ?? {}) as {
            data?: Record<string, unknown> | unknown[];
            errors?: Record<string, unknown> | unknown[];
        };
        const data = body.data && !Array.isArray(body.data) ? body.data : null;
        const errors = body.errors && !Array.isArray(body.errors) ? body.errors : null;
        if (data && Number(data.code) === 100) {
            return { status: "refunded", refundId: String(data.refund_id), providerCode: "100", raw: response.body };
        }
        return {
            status: "failed",
            providerCode: String(errors?.code ?? data?.code ?? response.status),
            message: String(errors?.message ?? data?.message ?? "refund rejected"),
            raw: response.body,
        };
    }

    parseWebhook(body: Record<string, unknown>, _settings: PspSettings): PspParsedCallback {
        const authority = typeof body.authority === "string" ? body.authority : null;
        const status = String(body.status ?? "").toUpperCase() === "PAID" ? "ok" : "failed";
        return { authority, status, raw: body };
    }
}

export const mockPspProvider = new MockPspProvider();
