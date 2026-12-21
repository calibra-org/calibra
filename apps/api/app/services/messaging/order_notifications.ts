import logger from "@adonisjs/core/services/logger";

import { OrderStatus } from "#enums/order_status";
import Customer from "#models/customer";
import type Order from "#models/order";
import OrderAddress from "#models/order_address";
import User from "#models/user";
import { resolveCurrencyConfig, toMoneyFormatConfig } from "#services/currency_config_service";
import { ShopMembers } from "#services/members/shop_members";
import type { MessageType } from "#services/messaging/contracts";
import { type MessageRecipient, messagingService } from "#services/messaging/messaging_service";
import { adminPageFor, shopIdentity } from "#services/messaging/shop_urls";
import { formatMoney } from "#services/money";
import { maybeTenantContext } from "#services/tenant_context";

export interface ShipmentInfo {
    trackingNumber: string | null;
    trackingUrl: string | null;
    carrier: string | null;
}

/** Shopper contact for an order: billing email, billing → shipping → customer phone, user locale. */
export async function shopperContact(order: Order): Promise<MessageRecipient> {
    const addresses = await OrderAddress.query().where("order_id", Number(order.id));
    const billing = addresses.find((row) => row.kind === "billing");
    const shipping = addresses.find((row) => row.kind === "shipping");
    let phone = billing?.phone ?? shipping?.phone ?? null;
    let locale: string | null = null;
    const email = order.billingEmail ?? billing?.email ?? null;
    if (order.customerId) {
        const customer = await Customer.query().where("id", Number(order.customerId)).first();
        phone = phone ?? customer?.phone ?? null;
        if (customer?.userId) {
            const user = await User.query().where("id", Number(customer.userId)).first();
            locale = user?.locale ?? null;
        }
    }
    return { phone, email, locale };
}

/**
 * The booked delivery slot as render params (`delivery_date` = Tehran `YYYY-MM-DD`,
 * `delivery_window` = `HH:MM-HH:MM`); the templates format them per locale (Jalali for Persian).
 */
function deliveryParams(order: Order): Record<string, string> {
    const date = order.deliverySlotDate?.toISODate() ?? null;
    if (!date || !order.deliverySlotStartsAt || !order.deliverySlotEndsAt) return {};
    return { delivery_date: date, delivery_window: `${order.deliverySlotStartsAt}-${order.deliverySlotEndsAt}` };
}

async function money(minor: bigint | number | string | null | undefined): Promise<string> {
    return formatMoney(Number(minor ?? 0), toMoneyFormatConfig(await resolveCurrencyConfig()));
}

/**
 * Never let a notification break the order flow: listeners run inline after the state change, so
 * any failure here is logged (without contact details) and swallowed.
 */
async function guarded(type: MessageType, order: Order | { id: number | bigint }, run: () => Promise<void>): Promise<void> {
    if (!maybeTenantContext()) return;
    try {
        await run();
    } catch (error) {
        logger.error({ err: error, type, order_id: Number(order.id) }, "order notification failed");
    }
}

async function notifyShopper(
    order: Order,
    type: MessageType,
    params: Record<string, string | number | null>,
    key: string,
): Promise<void> {
    await messagingService.enqueue({
        type,
        to: await shopperContact(order),
        params: {
            order_number: String(order.orderNumber),
            ...(type === "order_placed" || type === "order_paid" ? deliveryParams(order) : {}),
            ...params,
        },
        idempotencyKey: key,
        entity: { kind: "order", id: order.id },
    });
}

/**
 * «سفارش جدید» to every live owner and admin whose account has an email, in their account's language.
 * The key carries the membership id, so each recipient gets exactly one email per order. Sent when an
 * order is placed; a sales invoice's order is only a sale once paid, so `sales_invoices/mark_paid`
 * sends it then (`docs/invoices.md` §4.2), naming the buyer.
 */
export async function notifyOwnersNewOrder(order: Order, opts: { customer?: string } = {}): Promise<void> {
    const recipients = (await ShopMembers.members(order.tenantId, { min: "admin" })).filter((member) => member.email);
    if (recipients.length === 0) return;
    const shop = await shopIdentity(order.tenantId);
    const total = await money(order.grandTotal);
    for (const member of recipients) {
        await messagingService.enqueue({
            type: "owner_new_order",
            to: { email: member.email as string, locale: member.locale },
            params: {
                order_number: String(order.orderNumber),
                total,
                customer: opts.customer ?? order.billingEmail ?? "",
                admin_url: adminPageFor(shop, `/orders/${order.id}`),
            },
            idempotencyKey: `owner_new_order:${order.id}:${member.userId}`,
            entity: { kind: "order", id: order.id },
        });
    }
}

/**
 * Shopper + merchant notifications for the order lifecycle, wired from `start/events.ts`. Every
 * message carries a deterministic idempotency key, so a replayed event or a double transition never
 * texts the shopper twice; "resend" flows pass a fresh suffix on purpose.
 */
export const orderNotifications = {
    async placed(order: Order, opts: { resendKey?: string } = {}): Promise<void> {
        await guarded("order_placed", order, async () => {
            const total = await money(order.grandTotal);
            const suffix = opts.resendKey ? `:resend:${opts.resendKey}` : "";
            await notifyShopper(order, "order_placed", { total }, `order_placed:${order.id}${suffix}`);
            if (opts.resendKey) return;

            await notifyOwnersNewOrder(order);
        });
    },

    async statusChanged(order: Order, from: OrderStatus, to: OrderStatus): Promise<void> {
        if (to === OrderStatus.Processing && (from === OrderStatus.Pending || from === OrderStatus.OnHold)) {
            await guarded("order_paid", order, async () => {
                await notifyShopper(order, "order_paid", { total: await money(order.grandTotal) }, `order_paid:${order.id}`);
            });
        }
        if (to === OrderStatus.Cancelled && from !== OrderStatus.Draft) {
            await guarded("order_cancelled", order, async () => {
                await notifyShopper(
                    order,
                    "order_cancelled",
                    { total: await money(order.grandTotal) },
                    `order_cancelled:${order.id}`,
                );
            });
        }
    },

    async shipped(order: Order, shipment: ShipmentInfo): Promise<void> {
        await guarded("order_shipped", order, async () => {
            await notifyShopper(
                order,
                "order_shipped",
                { tracking_number: shipment.trackingNumber, tracking_url: shipment.trackingUrl, carrier: shipment.carrier },
                `order_shipped:${order.id}`,
            );
        });
    },

    async refunded(orderId: number, refundId: number, amountMinor: number): Promise<void> {
        await guarded("order_refunded", { id: orderId }, async () => {
            const { default: OrderModel } = await import("#models/order");
            const order = await OrderModel.query().where("id", orderId).first();
            if (!order) return;
            await notifyShopper(order, "order_refunded", { amount: await money(amountMinor) }, `order_refunded:${refundId}`);
        });
    },
};

declare module "@adonisjs/core/types" {
    interface EventsList {
        /** Emitted by the admin "mark shipped" action when the shopper should be told. */
        "order:shipped": { order: Order; shipment: ShipmentInfo };
    }
}
