import { BaseTransformer } from "@adonisjs/core/transformers";

import type MessageDelivery from "#models/message_delivery";
import { maskRecipient } from "#services/messaging/phone";

/**
 * Admin Messages log row. The recipient is always masked and `secret_payload` / `params` are never
 * picked — the log proves *that* a message went out and how it fared, not what it said.
 */
export default class MessageDeliveryTransformer extends BaseTransformer<MessageDelivery> {
    toObject() {
        const row = this.resource;
        return {
            id: Number(row.id),
            channel: row.channel,
            type: row.type,
            status: row.status,
            recipient_masked: maskRecipient(row.recipient),
            locale: row.locale,
            provider: row.provider,
            sms_account: row.smsAccount,
            template: row.template,
            subject: row.subject,
            entity_kind: row.entityKind,
            entity_id: row.entityId === null ? null : Number(row.entityId),
            attempts: row.attempts,
            max_attempts: row.maxAttempts,
            provider_message_id: row.providerMessageId,
            provider_status: row.providerStatus,
            cost: row.cost,
            error_code: row.errorCode,
            error_message: row.errorMessage,
            next_attempt_at: row.nextAttemptAt?.toISO() ?? null,
            scheduled_for: row.scheduledFor?.toISO() ?? null,
            sent_at: row.sentAt?.toISO() ?? null,
            delivered_at: row.deliveredAt?.toISO() ?? null,
            failed_at: row.failedAt?.toISO() ?? null,
            created_at: row.createdAt?.toISO() ?? null,
        };
    }
}
