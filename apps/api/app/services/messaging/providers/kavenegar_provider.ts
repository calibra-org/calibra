import {
    type DeliveryReportRequest,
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
 * Kavenegar `return.status` → error kind, from the REST docs' Table 1 (kavenegar.com/rest.html,
 * checked 2026-11). The HTTP status mirrors `return.status` (confirmed live: a bad key answers
 * HTTP 403 with `return.status: 403`). Note that Kavenegar's **429 is "IP restricted"**, not a
 * throttle — the throttle is 451 — so it is a permanent account problem, not a retry.
 *
 * - account: 401 disabled, 403 invalid key, 407 access denied, 416 source IP mismatch, 426 needs
 *   the advanced service, 427 line needs access level, 429 IP restricted, 501 trial account may
 *   only text its owner.
 * - 418 insufficient credit; 411 invalid receptor; 412 invalid sender.
 * - 424 template missing / not approved, 432 template has no `%token`.
 * - 413 empty / too long, 420 links restricted, 422 bad characters, 431 bad token structure.
 * - 409 server unavailable, 451 too many calls; any 5xx → retried.
 */
function errorKind(status: number): SmsErrorKind {
    if ([401, 403, 407, 416, 426, 427, 429, 501].includes(status)) return "unauthorized";
    if (status === 418) return "out_of_credit";
    if (status === 411) return "invalid_recipient";
    if (status === 412) return "invalid_sender";
    if (status === 424 || status === 432) return "template_not_found";
    if ([413, 420, 422, 431].includes(status)) return "invalid_message";
    if (status === 451) return "rate_limited";
    if (status === 409 || status >= 500) return "server_error";
    return "unknown";
}

/** `token` … `token3` allow no whitespace; `token10` up to 5 spaces, `token20` up to 8 (docs). */
const TOKEN_MAX_LENGTH = 100;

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
 *   Kavenegar rejects whitespace in `token`..`token3` (error 431; only `token10`/`token20` allow a
 *   few spaces) and caps each at 100 chars, so a bad token fails locally as `invalid_message`
 *   instead of burning a request. Templates here only pass single-word tokens (codes).
 * - `getStatus` → `sms/status.json?messageid=` (only the last 48h; older ids answer status 100).
 * - `getCredit` → `account/info.json` → `entries.remaincredit` (Rial).
 * - Delivery reports: configured per line in the panel ("Status Callback URL", GET or POST); the
 *   callback carries `messageid` + `status` (Table 2 codes) as form or query params — field names
 *   per Kavenegar's official `kavenegar-examples-php/src/DeliveryCallBack.php`.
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
        for (const value of [token, token2, token3]) {
            if (value !== undefined && (/\s/.test(value) || value.length > TOKEN_MAX_LENGTH)) {
                throw new SmsProviderError("invalid_message", "Kavenegar lookup tokens must be ≤100 chars with no whitespace");
            }
        }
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

    async getCredit(): Promise<SmsCredit> {
        const envelope = await this.call("account/info.json", {});
        const info = (Array.isArray(envelope.entries) ? envelope.entries[0] : envelope.entries) as
            | { remaincredit?: number | string }
            | null
            | undefined;
        const amount = Number(info?.remaincredit);
        if (!Number.isFinite(amount)) throw new SmsProviderError("unknown", "Kavenegar account/info returned no credit");
        return { amount, unit: "rial" };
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
