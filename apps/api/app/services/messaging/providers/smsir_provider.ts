import {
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
 * SMS.ir body `status` → error kind. TODO(verify): codes taken from the public v1 docs table
 * (10–14 key/account problems, 20 throttled, 101 invalid line, 102 insufficient credit); confirm
 * against the current docs before go-live.
 */
function errorKind(httpStatus: number, status: number | undefined): SmsErrorKind {
    if (httpStatus === 401 || httpStatus === 403 || (status !== undefined && status >= 10 && status <= 14)) return "unauthorized";
    if (httpStatus === 429 || status === 20) return "rate_limited";
    if (status === 101) return "invalid_sender";
    if (status === 102) return "out_of_credit";
    if (httpStatus >= 500 || status === 0) return "server_error";
    return "unknown";
}

/** TODO(verify): `deliveryState` table recalled from the docs — check before go-live. */
const DELIVERY_STATE: Record<number, { status: SmsDeliveryStatus["status"]; errorCode: string | null }> = {
    1: { status: "delivered", errorCode: null },
    2: { status: "failed", errorCode: "undelivered" },
    3: { status: "sent", errorCode: null },
    4: { status: "failed", errorCode: "operator_failed" },
    5: { status: "sent", errorCode: null },
    6: { status: "failed", errorCode: "blacklisted" },
};

/**
 * SMS.ir (sms.ir, REST v1) adapter. Auth is the `X-API-KEY` header; bodies are JSON and every
 * response is `{ status, message, data }` with `status: 1` meaning success.
 *
 * - `sendText` → `POST /send/bulk` `{ lineNumber, messageText, mobiles: [to] }` → `data.messageIds[0]`.
 * - `sendTemplate` → `POST /send/verify` `{ mobile, templateId, parameters: [{ name, value }] }`.
 *   Parameter NAMES are defined per template in the SMS.ir panel; the engine passes ordered tokens,
 *   mapped onto {@link SmsIrSmsProvider.parameterNames}. TODO(verify): align with the shop's templates.
 * - `getStatus` → `GET /send/{messageId}` → `data.deliveryState`.
 * - No push delivery reports are wired; poll `getStatus` instead.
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

    /** Template parameter names, in token order. */
    static parameterNames = ["CODE", "TOKEN2", "TOKEN3"];

    constructor(private readonly config: HttpProviderConfig) {}

    async sendText(request: SmsTextRequest): Promise<SmsSendResult> {
        const data = await this.call<{ packId?: string; messageIds?: Array<number | string>; cost?: number }>(
            "POST",
            "/send/bulk",
            {
                lineNumber: request.from ? Number(request.from) : undefined,
                messageText: request.text,
                mobiles: [request.to],
            },
        );
        const messageId = data?.messageIds?.[0];
        if (messageId === undefined)
            throw new SmsProviderError("unknown", "SMS.ir accepted the request but returned no message id");
        return { messageId: String(messageId), status: "queued", providerStatus: "1", cost: data?.cost ?? null };
    }

    async sendTemplate(request: SmsTemplateRequest): Promise<SmsSendResult> {
        const data = await this.call<{ messageId?: number | string; cost?: number }>("POST", "/send/verify", {
            mobile: request.to,
            templateId: Number(request.template),
            parameters: request.tokens.map((value, index) => ({
                name: SmsIrSmsProvider.parameterNames[index] ?? `TOKEN${index + 1}`,
                value,
            })),
        });
        if (data?.messageId === undefined) throw new SmsProviderError("unknown", "SMS.ir verify returned no message id");
        return { messageId: String(data.messageId), status: "queued", providerStatus: "1", cost: data.cost ?? null };
    }

    async getStatus(messageId: string): Promise<SmsDeliveryStatus> {
        const data = await this.call<{ deliveryState?: number }>("GET", `/send/${encodeURIComponent(messageId)}`);
        const state = Number(data?.deliveryState);
        const mapped = DELIVERY_STATE[state] ?? { status: "sent", errorCode: null };
        return { messageId, status: mapped.status, providerStatus: String(state), errorCode: mapped.errorCode };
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
                errorKind(response.status, envelope.status),
                `SMS.ir ${response.status}/${envelope.status ?? "?"}: ${envelope.message ?? "request failed"}`,
                String(envelope.status ?? response.status),
            );
        }
        return envelope.data ?? null;
    }
}
