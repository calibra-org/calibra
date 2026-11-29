import {
    type DeliveryReportRequest,
    type SmsDeliveryStatus,
    type SmsErrorKind,
    type SmsProvider,
    type SmsProviderMetadata,
    SmsProviderError,
    type SmsSendResult,
    type SmsTemplateRequest,
    type SmsTextRequest,
} from "#services/messaging/contracts";
import { formBody, providerFetch, trimBase } from "#services/messaging/providers/http";

export interface HttpProviderConfig {
    apiKey: string;
    baseUrl: string;
    timeoutMs: number;
}

/** Kavenegar `entries[].status` → engine status. Source: Kavenegar REST docs ("وضعیت پیام"). */
const ENTRY_STATUS: Record<number, SmsDeliveryStatus["status"]> = {
    1: "queued",
    2: "queued",
    4: "sent",
    5: "sent",
    6: "failed",
    10: "delivered",
    11: "failed",
    13: "failed",
    14: "failed",
    100: "failed",
};

/** Failure sub-codes worth surfacing in the admin log. */
const ENTRY_ERROR: Record<number, string> = {
    6: "operator_failed",
    11: "undelivered",
    13: "cancelled",
    14: "blacklisted",
    100: "unknown_message",
};

/**
 * Kavenegar `return.status` (mirrored as the HTTP status) → error kind. Codes from the Kavenegar
 * REST docs: 401 account disabled, 403 invalid API key, 411 invalid receptor, 412 invalid sender,
 * 418 insufficient credit, 424 template not found, 451 too many requests to one receptor.
 */
function errorKind(status: number): SmsErrorKind {
    if (status === 401 || status === 403 || status === 407) return "unauthorized";
    if (status === 418) return "out_of_credit";
    if (status === 411) return "invalid_recipient";
    if (status === 412) return "invalid_sender";
    if (status === 424) return "template_not_found";
    if (status === 429 || status === 451) return "rate_limited";
    if (status >= 500) return "server_error";
    return "unknown";
}

interface KavenegarEntry {
    messageid: number | string;
    status: number;
    statustext?: string;
    cost?: number;
}

interface KavenegarEnvelope {
    return?: { status?: number; message?: string };
    entries?: KavenegarEntry[] | KavenegarEntry | null;
}

/**
 * Kavenegar (kavenegar.com) adapter over `fetch`. URL shape is `{base}/{API-KEY}/{scope}/{method}.json`
 * with form-encoded params; every response is `{ return: { status, message }, entries }`.
 *
 * - `sendText` → `sms/send.json` (`receptor`, `sender`, `message`, `localid`).
 * - `sendTemplate` → `verify/lookup.json` (`receptor`, `template`, `token`, `token2`, `token3`).
 *   TODO(verify): Kavenegar rejects whitespace in `token`..`token3`; only `token10`/`token20` allow
 *   spaces. Templates here only pass single-word tokens (codes, order numbers).
 * - `getStatus` → `sms/status.json?messageid=`.
 * - Delivery reports: the panel's "آدرس دریافت گزارش تحویل" posts `messageid` + `status` (form or
 *   query). TODO(verify): confirm the exact field names against a live callback before go-live.
 *
 * The mock gateway (`/__mock/sms/v1`) speaks this exact wire format, so the `mock` driver is this
 * class pointed at a different base URL — the adapter is exercised end to end in every dev run.
 */
export class KavenegarSmsProvider implements SmsProvider {
    readonly metadata: SmsProviderMetadata = {
        id: "kavenegar",
        name: "Kavenegar",
        production: true,
        supportsTemplates: true,
        supportsDeliveryReports: true,
        settings: [
            { key: "api_key", env: "SMS_API_KEY", label: "API key", secret: true, required: true },
            { key: "base_url", env: "SMS_BASE_URL", label: "API base URL", secret: false, required: false },
            { key: "from_number", env: "SMS_FROM", label: "Sender line", secret: false, required: true },
            { key: "template_otp", env: "SMS_TEMPLATE_OTP", label: "OTP lookup template", secret: false, required: true },
        ],
    };

    constructor(protected readonly config: HttpProviderConfig) {}

    async sendText(request: SmsTextRequest): Promise<SmsSendResult> {
        const envelope = await this.call("sms/send.json", {
            receptor: request.to,
            sender: request.from,
            message: request.text,
            localid: request.localId,
        });
        return this.firstEntry(envelope);
    }

    async sendTemplate(request: SmsTemplateRequest): Promise<SmsSendResult> {
        const [token, token2, token3] = request.tokens;
        const envelope = await this.call("verify/lookup.json", {
            receptor: request.to,
            template: request.template,
            token,
            token2,
            token3,
        });
        return this.firstEntry(envelope);
    }

    async getStatus(messageId: string): Promise<SmsDeliveryStatus> {
        const envelope = await this.call("sms/status.json", { messageid: messageId });
        const entry = this.entries(envelope)[0];
        if (!entry) throw new SmsProviderError("unknown", "Kavenegar status: empty entries");
        return this.toStatus(entry);
    }

    parseDeliveryReport(request: DeliveryReportRequest): SmsDeliveryStatus[] {
        const source = { ...request.query, ...request.body };
        const messageId = source.messageid;
        const status = Number(source.status);
        if ((typeof messageId !== "string" && typeof messageId !== "number") || !Number.isFinite(status)) return [];
        return [this.toStatus({ messageid: messageId, status })];
    }

    protected async call(path: string, fields: Record<string, string | number | null | undefined>): Promise<KavenegarEnvelope> {
        const url = `${trimBase(this.config.baseUrl)}/${encodeURIComponent(this.config.apiKey)}/${path}`;
        const response = await providerFetch(
            url,
            {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
                body: formBody(fields),
            },
            this.config.timeoutMs,
        );
        const envelope = (response.json ?? {}) as KavenegarEnvelope;
        const code = Number(envelope.return?.status ?? response.status);
        if (response.status >= 400 || code !== 200) {
            const effective = response.status >= 400 ? response.status : code;
            throw new SmsProviderError(
                errorKind(effective),
                `Kavenegar ${effective}: ${envelope.return?.message ?? "request failed"}`,
                String(effective),
            );
        }
        return envelope;
    }

    private entries(envelope: KavenegarEnvelope): KavenegarEntry[] {
        if (!envelope.entries) return [];
        return Array.isArray(envelope.entries) ? envelope.entries : [envelope.entries];
    }

    private firstEntry(envelope: KavenegarEnvelope): SmsSendResult {
        const entry = this.entries(envelope)[0];
        if (!entry) throw new SmsProviderError("unknown", "Kavenegar accepted the request but returned no entry");
        const status = ENTRY_STATUS[Number(entry.status)] ?? "queued";
        return {
            messageId: String(entry.messageid),
            status,
            providerStatus: `${entry.status}${entry.statustext ? ` ${entry.statustext}` : ""}`,
            cost: typeof entry.cost === "number" ? entry.cost : null,
        };
    }

    private toStatus(entry: KavenegarEntry): SmsDeliveryStatus {
        const code = Number(entry.status);
        return {
            messageId: String(entry.messageid),
            status: ENTRY_STATUS[code] ?? "sent",
            providerStatus: String(code),
            errorCode: ENTRY_ERROR[code] ?? null,
        };
    }
}
