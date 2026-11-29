import { column } from "@adonisjs/lucid/orm";

import { MessageDeliverySchema } from "#database/schema";
import type { MessageChannel, MessageStatus, MessageType } from "#services/messaging/contracts";

/** Non-secret render inputs stored on a delivery row (order number, tracking code, …). */
export type MessageParams = Record<string, string | number | boolean | null>;

/**
 * One outbound message on one channel — the messaging outbox + delivery ledger (see the create
 * migration). Written only by `#services/messaging/messaging_service`; the admin Messages log reads
 * it through `MessageDeliveryTransformer`, which masks `recipient` and never picks `secret_payload`.
 */
export default class MessageDelivery extends MessageDeliverySchema {
    static table = "message_deliveries";

    @column()
    declare channel: MessageChannel;

    @column()
    declare type: MessageType;

    @column()
    declare status: MessageStatus;

    /** Encrypted secrets (OTP code, reset link). Never serialized. */
    @column({ serializeAs: null })
    declare secretPayload: string | null;

    @column({ prepare: (value: unknown) => JSON.stringify(value ?? {}), consume: parseParams })
    declare params: MessageParams;
}

function parseParams(value: unknown): MessageParams {
    if (typeof value === "string") {
        try {
            return JSON.parse(value) as MessageParams;
        } catch {
            return {};
        }
    }
    return (value ?? {}) as MessageParams;
}
