import {
    type SmsErrorKind,
    type SmsProvider,
    type SmsProviderMetadata,
    SmsProviderError,
    type SmsSendResult,
    type SmsTemplateRequest,
    type SmsTextRequest,
} from "#services/messaging/contracts";
import { formBody, providerFetch, trimBase } from "#services/messaging/providers/http";
import type { HttpProviderConfig } from "#services/messaging/providers/kavenegar_provider";

interface GhasedakEnvelope {
    result?: { code?: number; message?: string };
    items?: Array<number | string> | null;
}

/** TODO(verify): Ghasedak result codes beyond 200 are not mapped individually yet. */
function errorKind(code: number): SmsErrorKind {
    if (code === 401 || code === 403) return "unauthorized";
    if (code === 429) return "rate_limited";
    if (code >= 500) return "server_error";
    return "unknown";
}

/**
 * Ghasedak (ghasedak.me) skeleton against the v2 REST API: `apikey` header, form-encoded bodies,
 * responses `{ result: { code, message }, items: [messageId] }`.
 *
 * - `sendText` → `POST /sms/send/simple` (`message`, `receptor`, `linenumber`).
 * - `sendTemplate` → `POST /verification/send/simple` (`receptor`, `type=1`, `template`, `param1..3`).
 *
 * TODO(verify): Ghasedak has since published a newer gateway API; confirm which one the account
 * uses, then add `getStatus` / delivery reports. Not exercised by the mock gateway.
 */
export class GhasedakSmsProvider implements SmsProvider {
    readonly metadata: SmsProviderMetadata = {
        id: "ghasedak",
        name: "Ghasedak",
        production: true,
        supportsTemplates: true,
        supportsDeliveryReports: false,
        settings: [
            { key: "api_key", env: "SMS_API_KEY", label: "API key", secret: true, required: true },
            { key: "base_url", env: "SMS_BASE_URL", label: "API base URL", secret: false, required: false },
            { key: "from_number", env: "SMS_FROM", label: "Line number", secret: false, required: true },
            { key: "template_otp", env: "SMS_TEMPLATE_OTP", label: "Verification template", secret: false, required: true },
        ],
    };

    constructor(private readonly config: HttpProviderConfig) {}

    async sendText(request: SmsTextRequest): Promise<SmsSendResult> {
        return this.call("/sms/send/simple", { message: request.text, receptor: request.to, linenumber: request.from });
    }

    async sendTemplate(request: SmsTemplateRequest): Promise<SmsSendResult> {
        const [param1, param2, param3] = request.tokens;
        return this.call("/verification/send/simple", {
            receptor: request.to,
            type: 1,
            template: request.template,
            param1,
            param2,
            param3,
        });
    }

    private async call(path: string, fields: Record<string, string | number | null | undefined>): Promise<SmsSendResult> {
        const response = await providerFetch(
            `${trimBase(this.config.baseUrl)}${path}`,
            {
                method: "POST",
                headers: {
                    apikey: this.config.apiKey,
                    "Content-Type": "application/x-www-form-urlencoded",
                    Accept: "application/json",
                },
                body: formBody(fields),
            },
            this.config.timeoutMs,
        );
        const envelope = (response.json ?? {}) as GhasedakEnvelope;
        const code = Number(envelope.result?.code ?? response.status);
        if (response.status >= 400 || code !== 200) {
            const effective = response.status >= 400 ? response.status : code;
            throw new SmsProviderError(
                errorKind(effective),
                `Ghasedak ${effective}: ${envelope.result?.message ?? "request failed"}`,
                String(effective),
            );
        }
        const messageId = envelope.items?.[0];
        if (messageId === undefined)
            throw new SmsProviderError("unknown", "Ghasedak accepted the request but returned no message id");
        return { messageId: String(messageId), status: "queued", providerStatus: String(code) };
    }
}
