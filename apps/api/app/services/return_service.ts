import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import { ACTIVE_RETURN_STATUSES, canReturnTransition, type ReturnReason, ReturnStatus } from "#enums/return_status";
import { AccountRuleException, ResourceConflictException } from "#exceptions/domain_exceptions";
import Customer from "#models/customer";
import type Order from "#models/order";
import OrderLineItem from "#models/order_line_item";
import ReturnRequest from "#models/return_request";
import ReturnRequestItem from "#models/return_request_item";
import type User from "#models/user";
import type { MessageType } from "#services/messaging/contracts";
import { messagingService } from "#services/messaging/messaging_service";
import { shopperContact } from "#services/messaging/order_notifications";
import { notifyAdmins } from "#services/notifications/admin_notifier";
import { RefundService } from "#services/refund_service";
import { type ReturnPolicy, readReturnPolicy, returnDeadline } from "#services/return_policy";
import { maybeTenantContext, withTenantTransaction } from "#services/tenant_context";
import { nextNumber } from "#services/tenant_numbering_service";

export type ReturnIneligibleReason = "disabled" | "not_delivered" | "window_expired" | "nothing_left";

export interface ReturnEligibility {
    eligible: boolean;
    reason: ReturnIneligibleReason | null;
    /** Last moment a return may be requested (ISO), or null when the order isn't delivered. */
    deadline: string | null;
    window_days: number;
    /** Units of each line still returnable (ordered − held by live return requests). */
    lines: Array<{ order_line_item_id: number; returnable_quantity: number }>;
}

export interface CreateReturnInput {
    items: Array<{ orderLineItemId: number; quantity: number }>;
    reason: ReturnReason;
    description?: string | null;
    photos?: string[];
}

function fail(code: string, message: string, status = 422): never {
    throw new AccountRuleException(code, message, status);
}

/** Units per order line already held by live return requests. */
async function heldQuantities(orderId: number, excludeReturnId?: number): Promise<Map<number, number>> {
    const query = ReturnRequestItem.query()
        .whereHas("returnRequest", (rr) => {
            rr.where("order_id", orderId).whereIn("status", ACTIVE_RETURN_STATUSES as string[]);
            if (excludeReturnId) rr.whereNot("id", excludeReturnId);
        })
        .select("order_line_item_id", "quantity");
    const held = new Map<number, number>();
    for (const row of await query) {
        const lineId = Number(row.orderLineItemId);
        held.set(lineId, (held.get(lineId) ?? 0) + row.quantity);
    }
    return held;
}

/** The refund (gross, minor units) and its tax share for `quantity` units of a line. */
export function lineRefundAmounts(line: Pick<OrderLineItem, "total" | "totalTax" | "quantity">, quantity: number) {
    const units = Math.max(1, line.quantity);
    const gross = Number(line.total) + Number(line.totalTax);
    return {
        amount: Math.round((gross * quantity) / units),
        tax: Math.round((Number(line.totalTax) * quantity) / units),
    };
}

/**
 * Shopper returns: eligibility (shop policy + delivery date + what is left to return), the request
 * itself, and the operator's discrete decisions — approve, reject, mark received, refund. The
 * refund goes through {@link RefundService} (same ledger, PSP hook, restock and `order:refunded`
 * notification as any admin refund), keyed `return-<id>` so a retried click never refunds twice.
 */
export class ReturnService {
    constructor(private readonly refunds = new RefundService()) {}

    async eligibility(order: Order, policy?: ReturnPolicy): Promise<ReturnEligibility> {
        const resolved = policy ?? (await readReturnPolicy());
        const lines = await OrderLineItem.query().where("order_id", Number(order.id)).orderBy("id", "asc");
        const held = await heldQuantities(Number(order.id));
        const remaining = lines.map((line) => ({
            order_line_item_id: Number(line.id),
            returnable_quantity: Math.max(0, line.quantity - (held.get(Number(line.id)) ?? 0)),
        }));
        const deadline = returnDeadline(order.dateCompletedAt, resolved);
        const base = { deadline: deadline?.toISO() ?? null, window_days: resolved.windowDays, lines: remaining };

        if (!resolved.enabled) return { ...base, eligible: false, reason: "disabled" };
        if (order.status !== OrderStatus.Completed || !deadline) return { ...base, eligible: false, reason: "not_delivered" };
        if (deadline < DateTime.utc()) return { ...base, eligible: false, reason: "window_expired" };
        if (remaining.every((line) => line.returnable_quantity === 0))
            return { ...base, eligible: false, reason: "nothing_left" };
        return { ...base, eligible: true, reason: null };
    }

    async create(order: Order, customer: Customer, input: CreateReturnInput): Promise<ReturnRequest> {
        const orderId = Number(order.id);
        const [acquired, created] = await lock.createLock(`order:${orderId}:returns`, "15s").runImmediately(async () => {
            const eligibility = await this.eligibility(order);
            if (!eligibility.eligible) {
                const codes: Record<ReturnIneligibleReason, string> = {
                    disabled: "E_RETURNS_DISABLED",
                    not_delivered: "E_RETURN_NOT_DELIVERED",
                    window_expired: "E_RETURN_WINDOW_EXPIRED",
                    nothing_left: "E_RETURN_NOTHING_LEFT",
                };
                fail(codes[eligibility.reason!], `Order is not returnable (${eligibility.reason})`);
            }
            const returnable = new Map(eligibility.lines.map((line) => [line.order_line_item_id, line.returnable_quantity]));
            const merged = new Map<number, number>();
            for (const item of input.items) {
                merged.set(item.orderLineItemId, (merged.get(item.orderLineItemId) ?? 0) + item.quantity);
            }
            for (const [lineId, quantity] of merged) {
                if (!returnable.has(lineId)) fail("E_RETURN_LINE_INVALID", `Line ${lineId} does not belong to this order`);
                if (quantity > (returnable.get(lineId) ?? 0)) {
                    fail("E_RETURN_QUANTITY_EXCEEDS", `Quantity ${quantity} exceeds what is returnable for line ${lineId}`);
                }
            }

            return withTenantTransaction(async (trx) => {
                const request = await ReturnRequest.create(
                    {
                        returnNumber: await nextNumber("return", { client: trx }),
                        orderId,
                        customerId: customer.id,
                        status: ReturnStatus.Requested,
                        reason: input.reason,
                        description: input.description ?? null,
                        photos: input.photos ?? [],
                        requestedAt: DateTime.utc(),
                    },
                    { client: trx },
                );
                await ReturnRequestItem.createMany(
                    [...merged].map(([lineId, quantity]) => ({ returnRequestId: request.id, orderLineItemId: lineId, quantity })),
                    { client: trx },
                );
                return request;
            });
        });
        if (!acquired) {
            throw new ResourceConflictException("order is being processed concurrently", {
                resource: "orders",
                id: orderId,
                code: "E_CONCURRENT_PROCESSING",
            });
        }

        await notifyAdmins({
            type: "return.requested",
            titleKey: "notifications.return_requested.title",
            bodyKey: "notifications.return_requested.body",
            params: { return_number: Number(created.returnNumber), order_number: Number(order.orderNumber) },
            entityKind: "return",
            entityId: created.id,
        });
        await this.notifyShopper(created, order, "return_requested");
        return created;
    }

    /** Shopper withdraws a request the shop hasn't decided on yet. */
    async cancel(request: ReturnRequest): Promise<ReturnRequest> {
        return this.move(request, ReturnStatus.Cancelled, (row) => {
            row.cancelledAt = DateTime.utc();
        });
    }

    async approve(request: ReturnRequest, actor: User, note: string | null): Promise<ReturnRequest> {
        const updated = await this.move(request, ReturnStatus.Approved, (row) => {
            row.decidedAt = DateTime.utc();
            row.decidedByUserId = actor.id;
            row.adminNote = note;
        });
        await this.notifyShopper(updated, null, "return_approved", note);
        return updated;
    }

    async reject(request: ReturnRequest, actor: User, note: string): Promise<ReturnRequest> {
        const updated = await this.move(request, ReturnStatus.Rejected, (row) => {
            row.decidedAt = DateTime.utc();
            row.decidedByUserId = actor.id;
            row.adminNote = note;
        });
        await this.notifyShopper(updated, null, "return_rejected", note);
        return updated;
    }

    async markReceived(request: ReturnRequest, note: string | null): Promise<ReturnRequest> {
        return this.move(request, ReturnStatus.Received, (row) => {
            row.receivedAt = DateTime.utc();
            if (note) row.adminNote = note;
        });
    }

    /**
     * Refund the returned units through the regular refund service (line-level, gross amounts,
     * optional restock). The shopper hears about it from the existing `order_refunded` message.
     */
    async refund(request: ReturnRequest, actor: User, opts: { restock: boolean }): Promise<ReturnRequest> {
        if (!canReturnTransition(request.status, ReturnStatus.Refunded)) {
            fail("E_RETURN_ILLEGAL_TRANSITION", `Illegal return transition: ${request.status} → refunded`);
        }
        const items = await ReturnRequestItem.query().where("return_request_id", Number(request.id)).preload("lineItem");
        const lineItems = items.map((item) => {
            const { amount, tax } = lineRefundAmounts(item.lineItem, item.quantity);
            return {
                orderLineItemId: Number(item.orderLineItemId),
                quantity: item.quantity,
                refundAmountMinor: amount,
                refundTaxMinor: tax,
            };
        });
        const refund = await this.refunds.create(
            Number(request.orderId),
            { lineItems, reason: `Return #${request.returnNumber}`, restockRequested: opts.restock },
            { actor, idempotencyKey: `return-${request.id}` },
        );
        return this.move(request, ReturnStatus.Refunded, (row) => {
            row.refundId = refund.id;
            row.refundAmountMinor = Number(refund.amountMinor);
            row.refundedAt = DateTime.utc();
        });
    }

    private async move(request: ReturnRequest, to: ReturnStatus, apply: (row: ReturnRequest) => void): Promise<ReturnRequest> {
        return withTenantTransaction(async (trx) => {
            const row = await ReturnRequest.query({ client: trx }).where("id", Number(request.id)).forUpdate().firstOrFail();
            if (!canReturnTransition(row.status, to)) {
                fail("E_RETURN_ILLEGAL_TRANSITION", `Illegal return transition: ${row.status} → ${to}`);
            }
            row.useTransaction(trx);
            row.status = to;
            apply(row);
            await row.save();
            return row;
        });
    }

    /** Best effort: a messaging hiccup never undoes the shopper's request or the operator's decision. */
    private async notifyShopper(request: ReturnRequest, order: Order | null, type: MessageType, note?: string | null) {
        if (!maybeTenantContext()) return;
        try {
            const owner = order ?? (await request.related("order").query().firstOrFail());
            const to = await shopperContact(owner);
            if (!to.email && request.customerId) {
                /** No checkout email on the order — fall back to the shopper's verified account email. */
                const customer = await Customer.query().where("id", Number(request.customerId)).preload("user").first();
                const email = customer?.user?.email;
                if (typeof email === "string" && email.length > 0) to.email = email;
            }
            await messagingService.enqueue({
                type,
                to,
                params: {
                    return_number: String(request.returnNumber),
                    order_number: String(owner.orderNumber),
                    note: note ?? null,
                },
                idempotencyKey: `${type}:${request.id}`,
                entity: { kind: "order", id: owner.id },
            });
        } catch (error) {
            logger.error({ err: error, type, return_id: Number(request.id) }, "return notification failed");
        }
    }
}

export const returnService = new ReturnService();
