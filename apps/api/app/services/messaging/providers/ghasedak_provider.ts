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

type Json = Record<string, unknown>;

/**
 * Case-insensitive property read. Ghasedak's docs show PascalCase (`Data`, `IsSuccess`,
 * `MessageId`) but the live gateway answers camelCase (`data`, `isSuccess`) — accept both.
 */
export function field(source: unknown, name: string): unknown {
    if (!source || typeof source !== "object") return undefined;
    const record = source as Json;
    if (name in record) return record[name];
    const lower = name.toLowerCase();
    const key = Object.keys(record).find((k) => k.toLowerCase() === lower);
    return key === undefined ? undefined : record[key];
}

/**
 * Gateway `statusCode` (mirrored as the HTTP status — confirmed live for 401) → error kind, from
 * ghasedak.me/docs (checked 2026-11). Codes are reused for several causes, so they map to the
 * kind a human must fix: 401 invalid key / inactive account, 406 line ownership unverified,
 * 412 line access denied / expired / "may only text your own number", 413 message > 1000 chars,
 * 416 source IP mismatch, 418 insufficient credit, 420 link not allowed, 422 bad characters,
 * 426 plan upgrade required, 428 invalid template, **429 template parameter not found** (not a
 * throttle), 451 duplicate request (never retried — it may already have gone out), 500 error.
 */
export function ghasedakErrorKind(code: number): SmsErrorKind {
    if (code === 401 || code === 416 || code === 426) return "unauthorized";
    if (code === 418) return "out_of_credit";
    if (code === 406 || code === 412) return "invalid_sender";
    if (code === 428 || code === 429) return "template_not_found";
    if (code === 413 || code === 420 || code === 422) return "invalid_message";
    if (code >= 500) return "server_error";
    return "unknown";
}

/** `CheckSmsStatus` item `Status`. */
const DELIVERY_STATE: Record<number, { status: SmsDeliveryStatus["status"]; errorCode: string | null }> = {
    0: { status: "sent", errorCode: null },
    1: { status: "failed", errorCode: "cancelled" },
    2: { status: "failed", errorCode: "blacklisted" },
    3: { status: "sent", errorCode: null },
    4: { status: "failed", errorCode: "undelivered" },
    5: { status: "delivered", errorCode: null },
    6: { status: "failed", errorCode: "operator_failed" },
    7: { status: "failed", errorCode: "debug_mode" },
    8: { status: "sent", errorCode: null },
};

/** `SendOtpWithParams` takes `param1` … `param10`. */
const MAX_PARAMS = 10;

/**
 * Ghasedak adapter over the **gateway** REST API — the only one documented at ghasedak.me/docs and
 * used by Ghasedak's current official SDKs (`ghasedak_sms_node` …); the old `api.ghasedak.me/v2`
 * form API is legacy. Base `https://gateway.ghasedak.me/rest/api/v1/WebService`, `ApiKey` header,
 * JSON bodies, envelope `{ data, isSuccess, statusCode, message }` (casing varies, see {@link field}).
 *
 * - `sendText` → `POST /SendSingleSMS` `{ message, lineNumber, receptor, clientReferenceId }` →
 *   `data.messageId` (a string). `lineNumber` is required.
 * - `sendTemplate` → `POST /SendOtpWithParams` `{ receptors: [{ mobile, clientReferenceId }],
 *   templateName, param1..param10, isVoice: false }` → `data.items[0].messageId`. The positional
 *   variant fits the engine's ordered tokens; the template must contain `%param1%`.
 * - `getStatus` → `GET /CheckSmsStatus?Ids=<id>&Type=1` → item `status`.
 * - `getCredit` → `GET /GetAccountInformation` → `data.credit` (Rial).
 * - No push delivery reports are documented; rows are polled via `getStatus`. No sandbox exists.
 */
export class GhasedakSmsProvider implements SmsProvider {
    readonly metadata: SmsProviderMetadata = {
        id: "ghasedak",
        name: "Ghasedak",
        production: true,
        supportsTemplates: true,
        supportsDeliveryReports: false,
        settings: [
            { key: "api_key", env: "SMS_API_KEY", label: "ApiKey", secret: true, required: true },
            { key: "base_url", env: "SMS_BASE_URL", label: "API base URL", secret: false, required: false },
            { key: "from_number", env: "SMS_FROM", label: "Line number", secret: false, required: true },
            { key: "template_otp", env: "SMS_TEMPLATE_OTP", label: "OTP template name", secret: false, required: true },
        ],
    };

    constructor(private readonly config: HttpProviderConfig) {}

    async sendText(request: SmsTextRequest): Promise<SmsSendResult> {
        if (!request.from) throw new SmsProviderError("invalid_sender", "Ghasedak requires a sender line (lineNumber)");
        const data = await this.call("POST", "/SendSingleSMS", {
            message: request.text,
            lineNumber: request.from,
            receptor: request.to,
            clientReferenceId: request.localId,
        });
        const messageId = field(data, "messageId");
        if (messageId === undefined || messageId === null || messageId === "") {
            throw new SmsProviderError("unknown", "Ghasedak accepted the request but returned no message id");
        }
        return { messageId: String(messageId), status: "queued", providerStatus: "200", cost: numberOrNull(field(data, "cost")) };
    }

    async sendTemplate(request: SmsTemplateRequest): Promise<SmsSendResult> {
        if (request.tokens.length === 0 || request.tokens.length > MAX_PARAMS) {
            throw new SmsProviderError("invalid_message", "Ghasedak OTP templates take 1–10 parameters");
        }
        const params = Object.fromEntries(request.tokens.map((value, index) => [`param${index + 1}`, value]));
        const data = await this.call("POST", "/SendOtpWithParams", {
            receptors: [{ mobile: request.to, clientReferenceId: null }],
            templateName: request.template,
            ...params,
            isVoice: false,
        });
        const items = field(data, "items");
        const first = Array.isArray(items) ? items[0] : undefined;
        const messageId = field(first, "messageId");
        if (messageId === undefined || messageId === null || messageId === "") {
            throw new SmsProviderError("unknown", "Ghasedak OTP send returned no message id");
        }
        return {
            messageId: String(messageId),
            status: "queued",
            providerStatus: "200",
            cost: numberOrNull(field(first, "cost")),
        };
    }

    async getStatus(messageId: string): Promise<SmsDeliveryStatus> {
        const data = await this.call("GET", `/CheckSmsStatus?Ids=${encodeURIComponent(messageId)}&Type=1`);
        const list = Array.isArray(data) ? data : field(data, "items");
        const item = Array.isArray(list) ? list.find((row) => String(field(row, "messageId")) === messageId) : undefined;
        if (!item) throw new SmsProviderError("unknown", "Ghasedak status: message not found");
        const code = Number(field(item, "status"));
        const mapped = DELIVERY_STATE[code] ?? { status: "sent", errorCode: null };
        return { messageId, status: mapped.status, providerStatus: String(code), errorCode: mapped.errorCode };
    }

    async getCredit(): Promise<SmsCredit> {
        const data = await this.call("GET", "/GetAccountInformation");
        const amount = Number(field(data, "credit"));
        if (!Number.isFinite(amount)) throw new SmsProviderError("unknown", "Ghasedak account information returned no credit");
        return { amount, unit: "rial" };
    }

    private async call(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
        const response = await providerFetch(
            `${trimBase(this.config.baseUrl)}${path}`,
            {
                method,
                headers: { ApiKey: this.config.apiKey, Accept: "application/json", "Content-Type": "application/json" },
                body: body === undefined ? undefined : JSON.stringify(body),
            },
            this.config.timeoutMs,
        );
        const envelope = response.json;
        const code = Number(field(envelope, "statusCode") ?? response.status);
        const ok = field(envelope, "isSuccess");
        if (response.status >= 400 || ok === false || (Number.isFinite(code) && code !== 200)) {
            const effective = response.status >= 400 ? response.status : code;
            const message = field(envelope, "message");
            throw new SmsProviderError(
                ghasedakErrorKind(effective),
                `Ghasedak ${effective}: ${typeof message === "string" ? message : "request failed"}`,
                String(effective),
            );
        }
        return field(envelope, "data") ?? null;
    }
}

function numberOrNull(value: unknown): number | null {
    const n = Number(value);
    return value === null || value === undefined || !Number.isFinite(n) ? null : n;
}
