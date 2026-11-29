import SettingsService from "#services/settings_service";
import { maybeTenantId } from "#services/tenant_context";
import env from "#start/env";

/**
 * Per-tenant SMS sender identity. Delivery itself lives in the messaging engine
 * (`#services/messaging/messaging_service` + the provider registry in `sms_registry.ts`); this module
 * only answers "which line does this shop send from?".
 *
 * Resolve the active tenant's SMS sender id: the `sms.from_number` setting if non-empty, else the
 * `SMS_FROM` env, else `null` (the provider's default line). Off-context it falls back to the env.
 */
export async function resolveSmsFrom(): Promise<string | null> {
    const envFrom = env.get("SMS_FROM") ?? null;
    if (maybeTenantId() === null) {
        return envFrom;
    }
    const sms = await new SettingsService().all("sms");
    const fromNumber = typeof sms.from_number === "string" ? sms.from_number.trim() : "";
    return fromNumber.length > 0 ? fromNumber : envFrom;
}
