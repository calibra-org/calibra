import { readBooleanSetting, readSetting } from "#services/payments/psp_provider";
import type {
    PspAmountUnit,
    PspCallbackInput,
    PspCallContext,
    PspCreatePaymentRequest,
    PspCreatePaymentResult,
    PspInquiryRequest,
    PspInquiryResult,
    PspParsedCallback,
    PspProvider,
    PspProviderMetadata,
    PspRefundRequest,
    PspRefundResult,
    PspSettings,
    PspVerifyRequest,
    PspVerifyResult,
    PspVerifyStatus,
} from "#services/payments/psp_provider";

/** ZarinPal's merchant-API GraphQL endpoint (refunds). There is no sandbox for it. */
export const ZARINPAL_GRAPHQL_URL = "https://next.zarinpal.com/api/v4/graphql/";

/**
 * ZarinPal Payment Gateway v4 (REST/JSON) — the reference implementation of {@link PspProvider}.
 * Verified end to end against `sandbox.zarinpal.com` on 2026-11-29 (request → StartPay → OK/NOK
 * callback → verify → inquiry → reverse); the recorded responses are the fixtures in
 * `tests/unit/payments/psp_providers.spec.ts` and `docs/payments/psp-sandbox-results.md`.
 *
 *   POST {base}/v4/payment/request.json  { merchant_id, amount, currency, callback_url, description, metadata }
 *        → 200 { data: { code: 100, message, authority, fee_type, fee }, errors: [] }
 *   GET  {base}/StartPay/{authority}      (shopper's browser)
 *   GET  callback_url?Authority=…&Status=OK|NOK
 *   POST {base}/v4/payment/verify.json   { merchant_id, amount, authority }
 *        → 200 { data: { code: 100 | 101, ref_id (number), card_pan, card_hash, fee, shaparak_fee, order_id } }
 *   POST {base}/v4/payment/inquiry.json  { merchant_id, authority } → 200 { data: { code: 100, status } }
 *   POST {base}/v4/payment/reverse.json  { merchant_id, authority } → 200 { data: { code: 100, message: "Reversed" } }
 *
 * Observed wire facts the mapping depends on:
 * - business errors come back as **HTTP 401/422** with `{ data: {}, errors: { code, message, validations } }`
 *   (`data` is an empty object, not `[]`); inquiry of an unknown authority answers a Laravel
 *   validation body instead, `{ message, errors: { authority: ["Invalid authority.", "-54"] } }`;
 * - `currency: "IRT"` makes `amount` toman (the hosted page shows ×10 rial) and verify must then
 *   send the same toman amount — a rial amount answers `-50`;
 * - a NOK callback leaves inquiry at `IN_BANK` (not `FAILED`) until the session expires;
 * - verify codes: `100` paid, `101` verified before (same body), `-50` amount mismatch,
 *   `-51` not paid, `-53` other merchant, `-54` unknown authority, `-55` not found, `-9` validation.
 *
 * **Refunds** take two paths ({@link ZarinpalProvider.refund}): a full refund within 30 minutes of
 * payment uses `reverse.json` (instant, no fee, sandbox-verified; needs the server IP pinned on the
 * terminal in production, else `-62`); anything else — partial, later, or a reverse the bank
 * refuses — goes to the merchant GraphQL API (`AddRefund`) with the panel's access token.
 */
export class ZarinpalProvider implements PspProvider {
    readonly metadata: PspProviderMetadata = {
        code: "zarinpal",
        displayName: { fa: "زرین‌پال", en: "ZarinPal" },
        status: "live",
        amountUnit: "rial",
        capabilities: { refunds: true, partialRefunds: true, inquiry: true, webhook: false },
        docsUrl: "https://www.zarinpal.com/docs/paymentGateway/",
        settings: [
            {
                key: "merchant_id",
                type: "secret",
                required: true,
                label: { fa: "مرچنت کد (Merchant ID)", en: "Merchant ID" },
                help: {
                    fa: "شناسه ۳۶ کاراکتری درگاه از پنل زرین‌پال. در حالت Sandbox هر UUID پذیرفته می‌شود.",
                    en: "36-character terminal id from the ZarinPal panel. Any UUID works in sandbox mode.",
                },
            },
            {
                key: "sandbox",
                type: "boolean",
                default: false,
                label: { fa: "حالت Sandbox", en: "Sandbox mode" },
                help: {
                    fa: "درخواست‌ها به sandbox.zarinpal.com ارسال می‌شوند و پولی جابه‌جا نمی‌شود. در محیط production پذیرفته نمی‌شود.",
                    en: "Send requests to sandbox.zarinpal.com; no money moves. Refused in production.",
                },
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
            {
                key: "access_token",
                type: "secret",
                label: { fa: "توکن دسترسی API (برای استرداد)", en: "API access token (refunds)" },
                help: {
                    fa: "از پنل زرین‌پال ← توسعه‌دهندگان. برای استرداد جزئی یا استرداد بعد از ۳۰ دقیقه لازم است.",
                    en: "From the ZarinPal panel → Developers. Needed for partial refunds and refunds after 30 minutes.",
                },
            },
            {
                key: "terminal_id",
                type: "text",
                label: { fa: "شناسه ترمینال (اختیاری)", en: "Terminal ID (optional)" },
                help: {
                    fa: "شناسه عددی درگاه در پنل؛ برای جلوگیری از استرداد تکراری هنگام تلاش مجدد استفاده می‌شود.",
                    en: "Numeric terminal id from the panel; used to detect an earlier refund on retry.",
                },
            },
            {
                key: "refund_method",
                type: "select",
                default: "CARD",
                label: { fa: "روش واریز استرداد", en: "Refund payout method" },
                options: [
                    { value: "CARD", label: { fa: "کارت به کارت (فوری)", en: "Card (instant)" } },
                    { value: "PAYA", label: { fa: "پایا", en: "PAYA (bank transfer)" } },
                ],
            },
        ],
    };

    amountUnit(settings: PspSettings): PspAmountUnit {
        return readSetting(this, settings, "amount_unit") === "toman" ? "toman" : "rial";
    }

    isSandbox(settings: PspSettings): boolean {
        return readSetting(this, settings, "api_base_url") === "" && readBooleanSetting(this, settings, "sandbox");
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
        if (code === -53 || code === -54 || code === -55) return "not_found";
        return "error";
    }

    async inquire(request: PspInquiryRequest, ctx: PspCallContext): Promise<PspInquiryResult> {
        const response = await ctx.http.postJson(
            this.endpoint(ctx.settings, "/v4/payment/inquiry.json"),
            { merchant_id: readSetting(this, ctx.settings, "merchant_id"), authority: request.authority },
            { idempotent: true },
        );
        const { data, error } = readEnvelope(response.body);
        if (!data) {
            const code = Number(error?.code);
            return {
                status: code === -54 || code === -53 ? "not_found" : "unknown",
                providerCode: Number.isFinite(code) ? String(code) : "",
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

    /**
     * Full refund of an untouched payment → `reverse.json` first (works only within 30 minutes of
     * payment). `-61` ("not in success status") on a retry means our earlier reverse went through:
     * inquiry confirms `REVERSED` and the call reports success instead of refunding twice. A reverse
     * the bank or ZarinPal refuses (`-60` / `-62` / `-63`) — and every partial refund — falls
     * through to the GraphQL `AddRefund` mutation, which needs the `access_token` setting.
     */
    async refund(request: PspRefundRequest, ctx: PspCallContext): Promise<PspRefundResult> {
        const isFull = request.refundedAmount === 0 && request.amount === request.capturedAmount;
        let reverseRaw: unknown = null;
        if (isFull) {
            const response = await ctx.http.postJson(
                this.endpoint(ctx.settings, "/v4/payment/reverse.json"),
                { merchant_id: readSetting(this, ctx.settings, "merchant_id"), authority: request.authority },
                { idempotent: false },
            );
            reverseRaw = response.body;
            const { data, error } = readEnvelope(response.body);
            const code = Number(data?.code ?? error?.code);
            if (code === 100) {
                return {
                    status: "refunded",
                    refundId: `zarinpal-reverse:${request.authority}`,
                    providerCode: "100",
                    raw: reverseRaw,
                };
            }
            if (code === -61) {
                const inquiry = await this.inquire({ authority: request.authority }, ctx);
                if (inquiry.status === "reversed") {
                    return {
                        status: "refunded",
                        refundId: `zarinpal-reverse:${request.authority}`,
                        providerCode: "-61",
                        raw: { reverse: reverseRaw, inquiry: inquiry.raw },
                    };
                }
            }
            if (code !== -60 && code !== -62 && code !== -63) {
                return {
                    status: "failed",
                    errorCode: code === -61 ? "refund_not_refundable" : undefined,
                    providerCode: Number.isFinite(code) ? String(code) : String(response.status),
                    message: String(error?.message ?? data?.message ?? "reverse rejected"),
                    raw: reverseRaw,
                };
            }
        }
        return this.graphqlRefund(request, ctx, reverseRaw);
    }

    private async graphqlRefund(request: PspRefundRequest, ctx: PspCallContext, reverseRaw: unknown): Promise<PspRefundResult> {
        const token = readSetting(this, ctx.settings, "access_token");
        if (!token) {
            return {
                status: "failed",
                errorCode: reverseRaw === null ? "refund_requires_access_token" : "refund_window_expired",
                message: "ZarinPal refunds outside the 30-minute reverse window need the API access token",
                raw: reverseRaw,
            };
        }
        if (!request.referenceId) {
            return {
                status: "failed",
                errorCode: "refund_missing_reference",
                message: "No ZarinPal ref_id on the payment",
                raw: null,
            };
        }
        const headers = { Authorization: `Bearer ${token}` };
        const terminalId = readSetting(this, ctx.settings, "terminal_id");
        const marker = request.idempotencyKey ? `calibra:${request.idempotencyKey}` : null;

        const session = await ctx.http.postJson(
            ZARINPAL_GRAPHQL_URL,
            {
                query: "query Session($reference_id: String, $terminal_id: ID) { Session(reference_id: $reference_id, terminal_id: $terminal_id) { id status amount } }",
                variables: { reference_id: request.referenceId, terminal_id: terminalId || null },
            },
            { idempotent: true, headers },
        );
        const sessionGql = readGraphql(session.body);
        if (sessionGql.error) return gqlFailure(sessionGql.error, session.body);
        const sessions = Array.isArray(sessionGql.data?.Session)
            ? (sessionGql.data.Session as Array<Record<string, unknown>>)
            : [];
        const sessionId = sessions[0]?.id;
        if (sessionId === undefined || sessionId === null) {
            return {
                status: "failed",
                errorCode: "refund_payment_not_found",
                message: "ZarinPal has no session for this ref_id",
                raw: session.body,
            };
        }

        if (marker && terminalId) {
            const existing = await this.findRefundByMarker(terminalId, marker, headers, ctx);
            if (existing)
                return {
                    status: "refunded",
                    refundId: `zarinpal-refund:${existing.id}`,
                    providerCode: "existing",
                    raw: existing,
                };
        }

        const method = readSetting(this, ctx.settings, "refund_method") === "PAYA" ? "PAYA" : "CARD";
        const response = await ctx.http.postJson(
            ZARINPAL_GRAPHQL_URL,
            {
                query: "mutation AddRefund($session_id: ID!, $amount: BigInteger!, $description: String, $method: InstantPayoutActionTypeEnum, $reason: RefundReasonEnum) { resource: AddRefund(session_id: $session_id, amount: $amount, description: $description, method: $method, reason: $reason) { terminal_id id amount timeline { refund_amount refund_time refund_status } } }",
                variables: {
                    session_id: String(sessionId),
                    amount: refundAmountInRial(request),
                    description: [marker, request.reason].filter(Boolean).join(" — ").slice(0, 255) || null,
                    method,
                    reason: "CUSTOMER_REQUEST",
                },
            },
            { idempotent: false, headers },
        );
        const gql = readGraphql(response.body);
        if (gql.error) return gqlFailure(gql.error, response.body);
        const resource = gql.data?.resource as Record<string, unknown> | undefined;
        if (!resource || resource.id === undefined || resource.id === null) {
            return {
                status: "failed",
                errorCode: "refund_rejected",
                message: "AddRefund returned no refund",
                raw: response.body,
            };
        }
        const timeline = resource.timeline as Record<string, unknown> | undefined;
        const refundStatus = String(timeline?.refund_status ?? "").toUpperCase();
        return {
            status:
                refundStatus === "FAILED" || refundStatus === "REJECTED"
                    ? "failed"
                    : refundStatus === "DONE"
                      ? "refunded"
                      : "pending",
            refundId: `zarinpal-refund:${resource.id}`,
            providerCode: refundStatus || undefined,
            raw: response.body,
        };
    }

    /**
     * Best-effort dedupe for a retried refund whose first `AddRefund` response was lost: scans the
     * terminal's latest refunds for our `calibra:<key>` marker in the description.
     * TODO(live-merchant): confirm `GetRefunds` field names against a real terminal.
     */
    private async findRefundByMarker(
        terminalId: string,
        marker: string,
        headers: Record<string, string>,
        ctx: PspCallContext,
    ): Promise<Record<string, unknown> | null> {
        try {
            const response = await ctx.http.postJson(
                ZARINPAL_GRAPHQL_URL,
                {
                    query: "query GetRefunds($terminal_id: ID!, $limit: Int) { refunds: GetRefunds(terminal_id: $terminal_id, limit: $limit) { id amount status description } }",
                    variables: { terminal_id: terminalId, limit: 50 },
                },
                { idempotent: true, headers },
            );
            const gql = readGraphql(response.body);
            const list = Array.isArray(gql.data?.refunds) ? (gql.data.refunds as Array<Record<string, unknown>>) : [];
            return list.find((row) => String(row.description ?? "").includes(marker)) ?? null;
        } catch {
            return null;
        }
    }
}

/** The GraphQL API takes rial regardless of the gateway's REST currency. */
function refundAmountInRial(request: PspRefundRequest): number {
    return request.amountUnit === "toman" ? request.amount * 10 : request.amount;
}

interface GraphqlError {
    readableCode: string;
    message: string;
}

/** `{ data, errors: [{ readable_code, message, fa_message }] }` — observed on next.zarinpal.com. */
function readGraphql(body: unknown): { data: Record<string, unknown> | null; error: GraphqlError | null } {
    const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const data = record.data && typeof record.data === "object" ? (record.data as Record<string, unknown>) : null;
    const first = Array.isArray(record.errors) ? (record.errors[0] as Record<string, unknown> | undefined) : undefined;
    const error = first
        ? { readableCode: String(first.readable_code ?? first.code ?? "GRAPHQL_ERROR"), message: String(first.message ?? "") }
        : null;
    return { data, error };
}

function gqlFailure(error: GraphqlError, raw: unknown): PspRefundResult {
    return {
        status: "failed",
        errorCode: error.readableCode === "UNAUTHORIZED" ? "refund_unauthorized" : "refund_rejected",
        providerCode: error.readableCode,
        message: error.message,
        raw,
    };
}

interface Envelope {
    data: Record<string, unknown> | null;
    error: { code?: unknown; message?: unknown } | null;
}

/**
 * `data` is a populated object on success; on error it is `{}` (observed) or `[]` (older docs),
 * and `errors` carries `{ code, message }`. A Laravel validation body
 * (`{ message, errors: { field: ["text", "-54"] } }`) is folded into the same shape.
 */
function readEnvelope(body: unknown): Envelope {
    const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const data =
        record.data && typeof record.data === "object" && !Array.isArray(record.data) && Object.keys(record.data).length > 0
            ? (record.data as Record<string, unknown>)
            : null;
    let error: Envelope["error"] = null;
    if (record.errors && typeof record.errors === "object" && !Array.isArray(record.errors)) {
        const errors = record.errors as Record<string, unknown>;
        if ("code" in errors || "message" in errors) {
            error = errors as Envelope["error"];
        } else {
            const codes = Object.values(errors)
                .flatMap((value) => (Array.isArray(value) ? value : []))
                .map((value) => String(value))
                .filter((value) => /^-?\d+$/.test(value));
            error = { code: codes[0], message: record.message };
        }
    }
    return { data, error };
}

export const zarinpalProvider = new ZarinpalProvider();
