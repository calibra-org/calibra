import type { MessageChannel, MessageType } from "#services/messaging/contracts";
import { TEMPLATES } from "#services/messaging/templates";
import SettingsService from "#services/settings_service";

/** Settings storage group holding every notification toggle (`<type>_<channel>` booleans). */
export const NOTIFICATIONS_SETTINGS_GROUP = "notifications";

/**
 * Operator-toggleable (type × channel) pairs and their defaults. Security messages (OTP, password
 * reset, invites) are `alwaysOn` in the template catalog and deliberately absent here — a shop must
 * not be able to switch off its own login codes. The owner new-order email is opt-in.
 */
export const NOTIFICATION_TOGGLES: ReadonlyArray<{ type: MessageType; channel: MessageChannel; fallback: boolean }> = [
    { type: "order_placed", channel: "sms", fallback: true },
    { type: "order_placed", channel: "email", fallback: true },
    { type: "order_paid", channel: "sms", fallback: true },
    { type: "order_paid", channel: "email", fallback: true },
    { type: "order_shipped", channel: "sms", fallback: true },
    { type: "order_shipped", channel: "email", fallback: true },
    { type: "order_cancelled", channel: "sms", fallback: true },
    { type: "order_cancelled", channel: "email", fallback: true },
    { type: "order_refunded", channel: "sms", fallback: true },
    { type: "order_refunded", channel: "email", fallback: true },
    { type: "owner_new_order", channel: "email", fallback: false },
    { type: "return_requested", channel: "sms", fallback: true },
    { type: "return_requested", channel: "email", fallback: true },
    { type: "return_approved", channel: "sms", fallback: true },
    { type: "return_approved", channel: "email", fallback: true },
    { type: "return_rejected", channel: "sms", fallback: true },
    { type: "return_rejected", channel: "email", fallback: true },
    { type: "product_back_in_stock", channel: "sms", fallback: true },
    { type: "product_back_in_stock", channel: "email", fallback: true },
    { type: "product_price_drop", channel: "sms", fallback: true },
    { type: "product_price_drop", channel: "email", fallback: true },
    { type: "account_welcome", channel: "sms", fallback: true },
    { type: "account_welcome", channel: "email", fallback: true },
];

export function toggleKey(type: MessageType, channel: MessageChannel): string {
    return `${type}_${channel}`;
}

/** Whether the active shop wants `type` delivered on `channel`. Always true for security messages. */
export async function isNotificationEnabled(type: MessageType, channel: MessageChannel): Promise<boolean> {
    if (TEMPLATES[type].alwaysOn) return true;
    const toggle = NOTIFICATION_TOGGLES.find((row) => row.type === type && row.channel === channel);
    if (!toggle) return false;
    const values = await new SettingsService().all(NOTIFICATIONS_SETTINGS_GROUP);
    const value = values[toggleKey(type, channel)];
    return typeof value === "boolean" ? value : toggle.fallback;
}
