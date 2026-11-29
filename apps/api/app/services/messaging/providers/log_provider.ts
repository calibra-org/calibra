import logger from "@adonisjs/core/services/logger";
import { randomUUID } from "node:crypto";

import type {
    SmsProvider,
    SmsProviderMetadata,
    SmsSendResult,
    SmsTemplateRequest,
    SmsTextRequest,
} from "#services/messaging/contracts";
import { maskRecipient } from "#services/messaging/phone";

/**
 * Null driver: accepts everything and writes a structured line WITHOUT the message body — bodies
 * carry OTP codes and reset links, which must never reach logs. Use the `mock` driver (dev inbox)
 * to read messages locally. Allowed in production only as an explicit "SMS disabled" choice.
 */
export class LogSmsProvider implements SmsProvider {
    readonly metadata: SmsProviderMetadata = {
        id: "log",
        name: "Log (no delivery)",
        production: true,
        supportsTemplates: true,
        supportsDeliveryReports: false,
        settings: [],
    };

    async sendText(request: SmsTextRequest): Promise<SmsSendResult> {
        return this.accept(request.to, { chars: request.text.length });
    }

    async sendTemplate(request: SmsTemplateRequest): Promise<SmsSendResult> {
        return this.accept(request.to, { template: request.template, tokens: request.tokens.length });
    }

    private accept(to: string, meta: Record<string, unknown>): SmsSendResult {
        const messageId = `log-${randomUUID()}`;
        logger.info(
            { channel: "sms", driver: "log", to: maskRecipient(to), message_id: messageId, ...meta },
            "SMS accepted (log driver, not delivered)",
        );
        return { messageId, status: "sent", providerStatus: "log" };
    }
}
