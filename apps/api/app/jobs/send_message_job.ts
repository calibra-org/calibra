import { Job } from "@adonisjs/queue";

import { recordQueueJobOutcome } from "#services/metrics/domain_metrics";

export interface SendMessagePayload {
    deliveryId: number;
    tenantId: number;
}

/**
 * Delivers one `message_deliveries` row. Retries are owned by the messaging engine, not the queue:
 * on a retryable failure the engine re-queues the row with backoff and dispatches a fresh job, so
 * every attempt is visible on the row (`attempts`, `next_attempt_at`, `error_*`). The job itself
 * never throws — a failed SMS must not fail the request that triggered it under the sync driver.
 */
export default class SendMessageJob extends Job<SendMessagePayload> {
    static options = {
        queue: "messages",
        maxRetries: 0,
        timeout: "2m",
    };

    async execute() {
        const startedAt = process.hrtime.bigint();
        const { messagingService } = await import("#services/messaging/messaging_service");
        await messagingService.deliverInTenant(this.payload.tenantId, this.payload.deliveryId);
        recordQueueJobOutcome("messages", "completed", Number(process.hrtime.bigint() - startedAt) / 1e9);
    }
}
