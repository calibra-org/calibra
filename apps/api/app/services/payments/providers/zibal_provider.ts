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

/** The documented test merchant: every API call succeeds with fake money. */
export const ZIBAL_SANDBOX_MERCHANT = "zibal";

/**
 * Zibal IPG (REST/JSON, amounts in Rial). Verified end to end against the public test merchant
 * `zibal` on 2026-11-29 (request → start page → success/cancel callback → verify → inquiry); the
 * recorded responses are the unit-test fixtures and `docs/payments/psp-sandbox-results.md`. Spec:
 * `https://api.zibal.ir/static/helpdocs/ipg.json` (rendered at help.zibal.ir/IPG/API).
 *
 *   POST https://gateway.zibal.ir/v1/request  { merchant, amount, callbackUrl, description, orderId, mobile }
 *        → { result: 100, trackId (int), message }
 *   GET  https://gateway.zibal.ir/start/{trackId}   (needs a Referer on the registered domain)
 *   GET  callbackUrl?success=1|0&status=2|3|…&trackId=…&orderId=…
 *   POST /v1/verify  { merchant, trackId } → { result: 100, status: 1, amount, refNumber, cardNumber, paidAt, orderId }
 *   POST /v1/inquiry { merchant, trackId } → { result: 100, status, amount, refNumber, verifiedAt, … }
 *
 * Every business answer is HTTP 200 with a `result` code except inquiry of an unknown `trackId`
 * (HTTP 400, `result: 203`). Verify results: `100` ok, `201` already verified (no other fields),
 * `202` unpaid/failed, `203` unknown trackId, `102`–`104` bad merchant. Payment `status`:
 * `-1` waiting, `1` paid+verified, `2` paid unverified, `3` cancelled, `4`–`12` bank failures,
 * `15`/`16` refunded/refunding, `18` reversed.
 *
 * **Reference id**: the sandbox answers verify with `refNumber: null` and `cardNumber: null`, and
 * `201` carries no fields at all, so the engine reference falls back to the `trackId` — unique
 * per payment and the key Zibal's panel and inquiry use. Production verifies return the Shaparak
 * `refNumber`, which wins when present.
 *
 * Refunds exist only through Zibal's separate "استرداد وجه" service with its own access token —
 * not integrated (`capabilities.refunds: false`).
 */
export class ZibalProvider implements PspProvider {
    readonly metadata: PspProviderMetadata = {
        code: "zibal",
        displayName: { fa: "زیبال", en: "Zibal" },
        status: "live",
        amountUnit: "rial",
        capabilities: { refunds: false, partialRefunds: false, inquiry: true, webhook: false },
        docsUrl: "https://help.zibal.ir/IPG/API/",
        settings: [
            {
                key: "merchant_id",
                type: "secret",
                required: true,
                label: { fa: "کد مرچنت", en: "Merchant code" },
                help: {
                    fa: "از پنل زیبال. در حالت Sandbox نادیده گرفته می‌شود.",
                    en: "From the Zibal panel. Ignored in sandbox mode.",
                },
            },
            {
                key: "sandbox",
                type: "boolean",
                default: false,
                label: { fa: "حالت Sandbox", en: "Sandbox mode" },
                help: {
                    fa: "از مرچنت آزمایشی zibal استفاده می‌شود و پولی جابه‌جا نمی‌شود. در محیط production پذیرفته نمی‌شود.",
                    en: "Uses Zibal's test merchant `zibal`; no money moves. Refused in production.",
                },
            },
        ],
    };

    private readonly base = "https://gateway.zibal.ir";

    isSandbox(settings: PspSettings): boolean {
        return readBooleanSetting(this, settings, "sandbox");
    }

    private merchant(settings: PspSettings): string {
        return this.isSandbox(settings) ? ZIBAL_SANDBOX_MERCHANT : readSetting(this, settings, "merchant_id");
    }

    async createPayment(request: PspCreatePaymentRequest, ctx: PspCallContext): Promise<PspCreatePaymentResult> {
        const body: Record<string, unknown> = {
            merchant: this.merchant(ctx.settings),
            amount: request.amount,
            callbackUrl: request.callbackUrl,
            description: request.description,
            orderId: request.orderRef,
        };
        if (request.mobile) body.mobile = request.mobile;
        const response = await ctx.http.postJson(`${this.base}/v1/request`, body, { idempotent: false });
        const data = record(response.body);
        if (Number(data.result) === 100 && data.trackId !== undefined && data.trackId !== null) {
            const trackId = String(data.trackId);
            return {
                ok: true,
                authority: trackId,
                redirectUrl: `${this.base}/start/${encodeURIComponent(trackId)}`,
                raw: response.body,
            };
        }
        return {
            ok: false,
            code: `psp_${data.result ?? response.status}`,
            message: String(data.message ?? "request rejected"),
            raw: response.body,
        };
    }

    parseCallback(input: PspCallbackInput, _settings: PspSettings): PspParsedCallback {
        const source = { ...input.body, ...input.query };
        const trackId = source.trackId === undefined || source.trackId === null ? "" : String(source.trackId);
        const success = String(source.success ?? "") === "1";
        const status = String(source.status ?? "");
        return {
            authority: trackId === "" ? null : trackId,
            status: success ? "ok" : status === "3" ? "cancelled" : "failed",
            raw: {
                trackId: trackId || null,
                success: source.success ?? null,
                status: source.status ?? null,
                orderId: source.orderId ?? null,
            },
        };
    }

    async verifyPayment(request: PspVerifyRequest, ctx: PspCallContext): Promise<PspVerifyResult> {
        const response = await ctx.http.postJson(
            `${this.base}/v1/verify`,
            { merchant: this.merchant(ctx.settings), trackId: trackIdValue(request.authority) },
            { idempotent: true },
        );
        const data = record(response.body);
        const code = Number(data.result);
        const result: PspVerifyResult = {
            status: mapVerifyResult(code),
            providerCode: Number.isFinite(code) ? String(code) : undefined,
            message: String(data.message ?? ""),
            raw: response.body,
        };
        if (result.status === "paid" || result.status === "already_verified") {
            result.referenceId =
                data.refNumber === undefined || data.refNumber === null ? request.authority : String(data.refNumber);
            if (typeof data.cardNumber === "string" && data.cardNumber !== "-") result.cardPanMasked = data.cardNumber;
            if (typeof data.amount === "number") result.amount = data.amount;
        }
        return result;
    }

    async inquire(request: PspInquiryRequest, ctx: PspCallContext): Promise<PspInquiryResult> {
        const response = await ctx.http.postJson(
            `${this.base}/v1/inquiry`,
            { merchant: this.merchant(ctx.settings), trackId: trackIdValue(request.authority) },
            { idempotent: true },
        );
        const data = record(response.body);
        const code = Number(data.result);
        if (code !== 100)
            return {
                status: code === 203 ? "not_found" : "unknown",
                providerCode: String(data.result ?? ""),
                raw: response.body,
            };
        return { status: mapPaymentStatus(Number(data.status)), providerCode: String(data.status ?? ""), raw: response.body };
    }
}

function mapVerifyResult(code: number): PspVerifyResult["status"] {
    if (code === 100) return "paid";
    if (code === 201) return "already_verified";
    if (code === 202) return "failed";
    if (code === 203) return "not_found";
    return "error";
}

/** Zibal payment `status` → inquiry status. */
function mapPaymentStatus(status: number): PspInquiryResult["status"] {
    if (status === 1) return "verified";
    if (status === 2) return "paid";
    if (status === -1) return "pending";
    if (status === 15 || status === 16 || status === 18) return "reversed";
    if (Number.isFinite(status) && status >= 3) return "failed";
    return "unknown";
}

/** The API types `trackId` as int64; send a number when the stored authority is numeric and safe. */
function trackIdValue(authority: string): number | string {
    const numeric = Number(authority);
    return /^\d+$/.test(authority) && Number.isSafeInteger(numeric) ? numeric : authority;
}

function record(body: unknown): Record<string, unknown> {
    return (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
}

export const zibalProvider = new ZibalProvider();
