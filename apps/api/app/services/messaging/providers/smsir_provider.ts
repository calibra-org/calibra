import {
    type SmsCredit,
    type SmsDeliveryStatus,
    type SmsErrorKind,
    type SmsProvider,
    type SmsProviderMetadata,
    SmsProviderError,
    type SmsSendResult,
    type SmsTemplateRequest,
    type SmsTextRequest,
} from "#services/messaging/contracts";
import { providerFetch, trimBase } from "#services/messaging/providers/http";
import type { HttpProviderConfig } from "#services/messaging/providers/kavenegar_provider";

interface SmsIrEnvelope<T> {
    status?: number;
    message?: string;
    data?: T | null;
}

/**
 * SMS.ir body `status` → error kind (sms.ir/rest-api "کدهای وضعیت", checked 2026-11). The API
 * also uses real HTTP codes (400 logical error, 401 auth, 429 throttle, 500) — confirmed live: a
 * bad key answers HTTP 401 `{ status: 10 }`.
 *
 * 0 system error · 10 invalid key · 11 key disabled · 12 key IP-restricted · 13 account disabled ·
 * 14 account suspended · 20 too many requests · 101 invalid line · 102 insufficient credit ·
 * 103 empty text · 104 invalid mobile · 105/106 >100 mobiles/texts · 107/108 empty lists ·
 * 109 invalid send time · 110 count mismatch · 111 unknown id · 112 nothing to delete ·
 * 113 template not found · 114 parameter > 25 chars · 115 blacklisted · 116 empty parameter name ·
 * 117 text not approved · 118 too many messages · 119 plan needs upgrade for custom templates ·
 * 123 line needs activation.
 */
export function smsIrErrorKind(httpStatus: number, status: number | undefined): SmsErrorKind {
    if (status !== undefined && status >= 10 && status <= 14) return "unauthorized";
    if (status === 20 || status === 118) return "rate_limited";
    if (status === 101 || status === 123) return "invalid_sender";
    if (status === 102) return "out_of_credit";
    if (status === 104 || status === 107 || status === 115) return "invalid_recipient";
    if (status === 113 || status === 119) return "template_not_found";
    if (status === 103 || status === 108 || status === 114 || status === 116 || status === 117) return "invalid_message";
    if (status === 0) return "server_error";
    if (httpStatus === 401 || httpStatus === 403) return "unauthorized";
    if (httpStatus === 429) return "rate_limited";
    if (httpStatus >= 500) return "server_error";
    return "unknown";
}

/** `deliveryState` (GET /send/{id}). `null` = no report yet. */
const DELIVERY_STATE: Record<number, { status: SmsDeliveryStatus["status"]; errorCode: string | null }> = {
    1: { status: "delivered", errorCode: null },
    2: { status: "failed", errorCode: "undelivered" },
    3: { status: "sent", errorCode: null },
    4: { status: "failed", errorCode: "operator_failed" },
    5: { status: "sent", errorCode: null },
    6: { status: "failed", errorCode: "error" },
    7: { status: "failed", errorCode: "blacklisted" },
};

/** Verify parameter values are capped at 25 chars (error 114). */
const PARAMETER_MAX_LENGTH = 25;

/**
 * Parse the configured template into id + parameter names. SMS.ir verify parameters are NAMED
 * (`#CODE#` in the template → `name: "CODE"`), while the engine hands over ordered tokens, so the
 * template setting is `<templateId>` (single parameter `CODE`, as in SMS.ir's sandbox template
 * 123456) or `<templateId>:<NAME1>,<NAME2>` for anything else.
 */
export function parseSmsIrTemplate(template: string): { templateId: number; names: string[] } {
    const [idPart, namesPart] = template.split(":", 2);
    const templateId = Number(idPart);
    if (!Number.isSafeInteger(templateId) || templateId <= 0) {
        throw new SmsProviderError("template_not_found", `SMS.ir template id must be numeric (got "${idPart}")`);
    }
    const names = (namesPart ?? "")
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name.length > 0);
    return { templateId, names: names.length > 0 ? names : ["CODE"] };
}

/**
 * SMS.ir (sms.ir, REST v1) adapter. Auth is the `X-API-KEY` header; bodies are camelCase JSON and
 * every response is `{ status, message, data }` with `status: 1` meaning success. Source:
 * https://sms.ir/rest-api/ cross-checked with the official `IPeCompany/SmsPanelV2.TypeScript` SDK.
 *
 * - `sendText` → `POST /send/bulk` `{ lineNumber, messageText, mobiles: [to] }` → `data.messageIds[0]`.
 *   An id of `0` means the number is blacklisted, `null` an invalid number / over-long text — both
 *   are permanent failures. `lineNumber` is required, so a missing sender fails as `invalid_sender`.
 * - `sendTemplate` → `POST /send/verify` `{ mobile, templateId, parameters: [{ name, value }] }`
 *   (see {@link parseSmsIrTemplate}); values over 25 chars fail locally.
 * - `getStatus` → `GET /send/{messageId}` → `data.deliveryState`.
 * - `getCredit` → `GET /credit` → `data` (a decimal in SMS.ir's own credit unit — the docs don't
 *   name it; per-message costs of 1.0 / 2.0 suggest SMS parts, so it is reported as `credit`).
 * - No push delivery reports are documented; rows are polled via `getStatus`.
 *
 * Sandbox: an API key of type "Sandbox" (panel → Developers → API keys) uses the same URLs, sends
 * nothing and charges nothing; its only verify template is `123456` (`کد تایید شما: #CODE#`).
 */
export class SmsIrSmsProvider implements SmsProvider {
    readonly metadata: SmsProviderMetadata = {
        id: "smsir",
        name: "SMS.ir",
        production: true,
        supportsTemplates: true,
        supportsDeliveryReports: false,
        settings: [
            { key: "api_key", env: "SMS_API_KEY", label: "X-API-KEY", secret: true, required: true },
            { key: "base_url", env: "SMS_BASE_URL", label: "API base URL", secret: false, required: false },
            { key: "from_number", env: "SMS_FROM", label: "Line number", secret: false, required: true },
            { key: "template_otp", env: "SMS_TEMPLATE_OTP", label: "Verify template id", secret: false, required: true },
        ],
    };

    constructor(private readonly config: HttpProviderConfig) {}

    async sendText(request: SmsTextRequest): Promise<SmsSendResult> {
        const lineNumber = request.from ? Number(request.from.replace(/^\+/, "")) : Number.NaN;
        if (!Number.isSafeInteger(lineNumber)) {
            throw new SmsProviderError("invalid_sender", "SMS.ir requires a numeric sender line (lineNumber)");
        }
        const data = await this.call<{ packId?: string; messageIds?: Array<number | null>; cost?: number }>(
            "POST",
            "/send/bulk",
            { lineNumber, messageText: request.text, mobiles: [request.to] },
        );
        const messageId = data?.messageIds?.[0];
        if (messageId === 0) throw new SmsProviderError("invalid_recipient", "SMS.ir: recipient is blacklisted", "blacklisted");
        if (messageId === null || messageId === undefined) {
            throw new SmsProviderError("invalid_recipient", "SMS.ir: invalid number or message too long", "rejected");
        }
        return { messageId: String(messageId), status: "queued", providerStatus: "1", cost: data?.cost ?? null };
    }

    async sendTemplate(request: SmsTemplateRequest): Promise<SmsSendResult> {
        const { templateId, names } = parseSmsIrTemplate(request.template);
        if (request.tokens.some((value) => value.length > PARAMETER_MAX_LENGTH)) {
            throw new SmsProviderError("invalid_message", "SMS.ir verify parameter values are limited to 25 characters");
        }
        const data = await this.call<{ messageId?: number | string; cost?: number }>("POST", "/send/verify", {
            mobile: request.to,
            templateId,
            parameters: request.tokens.map((value, index) => ({ name: names[index] ?? `TOKEN${index + 1}`, value })),
        });
        if (data?.messageId === undefined || data.messageId === null) {
            throw new SmsProviderError("unknown", "SMS.ir verify returned no message id");
        }
        return { messageId: String(data.messageId), status: "queued", providerStatus: "1", cost: data.cost ?? null };
    }

    async getStatus(messageId: string): Promise<SmsDeliveryStatus> {
        const data = await this.call<{ deliveryState?: number | null }>("GET", `/send/${encodeURIComponent(messageId)}`);
        const raw = data?.deliveryState;
        if (raw === null || raw === undefined) return { messageId, status: "sent", providerStatus: "pending", errorCode: null };
        const mapped = DELIVERY_STATE[Number(raw)] ?? { status: "sent", errorCode: null };
        return { messageId, status: mapped.status, providerStatus: String(raw), errorCode: mapped.errorCode };
    }

    async getCredit(): Promise<SmsCredit> {
        const data = await this.call<number | string>("GET", "/credit");
        const amount = Number(data);
        if (!Number.isFinite(amount)) throw new SmsProviderError("unknown", "SMS.ir /credit returned no amount");
        return { amount, unit: "credit" };
    }

    private async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T | null> {
        const response = await providerFetch(
            `${trimBase(this.config.baseUrl)}${path}`,
            {
                method,
                headers: { "X-API-KEY": this.config.apiKey, Accept: "application/json", "Content-Type": "application/json" },
                body: body === undefined ? undefined : JSON.stringify(body),
            },
            this.config.timeoutMs,
        );
        const envelope = (response.json ?? {}) as SmsIrEnvelope<T>;
        if (response.status >= 400 || envelope.status !== 1) {
            throw new SmsProviderError(
                smsIrErrorKind(response.status, envelope.status),
                `SMS.ir ${response.status}/${envelope.status ?? "?"}: ${envelope.message ?? "request failed"}`,
                String(envelope.status ?? response.status),
            );
        }
        return envelope.data ?? null;
    }
}
