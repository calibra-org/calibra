import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { messagingConfig } from "#services/messaging/messaging_service";
import { QUIET_HOURS_TIMEZONE } from "#services/messaging/quiet_hours";
import { mockSmsGateway } from "#services/mock_sms/mock_sms_gateway";
import { otpLimits } from "#services/otp_service";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const defaults = { retryDelaysMs: [...messagingConfig.retryDelaysMs], otp: { ...otpLimits } };

/**
 * Per-test messaging reset: empty outbox + OTP tables, a fresh mock gateway (manual delivery
 * reports, no injected failures) and zero retry backoff so retries run inline under the sync queue.
 */
export async function resetMessaging(): Promise<void> {
    const admin = db.connection("postgres_admin");
    await admin.from("message_deliveries").delete();
    await admin.from("otp_codes").delete();
    mockSmsGateway.reset();
    messagingConfig.retryDelaysMs = [0, 0, 0];
    Object.assign(otpLimits, defaults.otp);
    await admin
        .from("settings")
        .where("tenant_id", TEST_TENANT_ID)
        .where("group_key", "sms")
        .whereIn("key", ["driver", "api_key", "template_otp", "from_number"])
        .delete();
    pinQuietHoursClockToNoon();
}

/** Noon today in Tehran — outside any default quiet-hours window. */
export function pinQuietHoursClockToNoon(): void {
    messagingConfig.clock = () =>
        DateTime.now().setZone(QUIET_HOURS_TIMEZONE).set({ hour: 12, minute: 0, second: 0, millisecond: 0 }).toUTC();
}

/** Pin the quiet-hours clock to a fixed instant (restore with {@link pinQuietHoursClockToNoon}). */
export function setQuietHoursClock(instant: DateTime): void {
    messagingConfig.clock = () => instant;
}

/** Restore production tunables after a group. */
export function restoreMessagingDefaults(): void {
    messagingConfig.retryDelaysMs = [...defaults.retryDelaysMs];
    Object.assign(otpLimits, defaults.otp);
}

export interface DeliveryRow {
    id: number;
    channel: string;
    type: string;
    status: string;
    recipient: string;
    provider: string | null;
    template: string | null;
    subject: string | null;
    attempts: number;
    provider_message_id: string | null;
    provider_status: string | null;
    error_code: string | null;
    secret_payload: string | null;
    scheduled_for: Date | null;
    sms_account: string | null;
    idempotency_key: string;
}

/** Outbox rows for the test tenant (admin connection — committed state), oldest first. */
export async function deliveries(filter: { type?: string; channel?: string } = {}): Promise<DeliveryRow[]> {
    const query = db
        .connection("postgres_admin")
        .from("message_deliveries")
        .where("tenant_id", TEST_TENANT_ID)
        .orderBy("id", "asc");
    if (filter.type) query.where("type", filter.type);
    if (filter.channel) query.where("channel", filter.channel);
    return (await query) as DeliveryRow[];
}

/** Store a per-tenant setting directly (cache is cold per test). */
export async function setTenantSetting(group: string, key: string, value: unknown, type = "string"): Promise<void> {
    const now = DateTime.utc().toSQL();
    await db
        .connection("postgres_admin")
        .table("settings")
        .insert({
            tenant_id: TEST_TENANT_ID,
            group_key: group,
            key,
            value: JSON.stringify(value),
            type,
            created_at: now,
            updated_at: now,
        })
        .onConflict(["tenant_id", "group_key", "key"])
        .merge(["value", "type", "updated_at"]);
}

export async function clearTenantSettings(group: string): Promise<void> {
    await db.connection("postgres_admin").from("settings").where("tenant_id", TEST_TENANT_ID).where("group_key", group).delete();
}
