import { DateTime } from "luxon";

import SettingsService from "#services/settings_service";

/** Settings storage group for the shop's return policy (`enabled`, `window_days`). */
export const RETURNS_SETTINGS_GROUP = "returns";

export const RETURN_POLICY_DEFAULTS = { enabled: true, windowDays: 7 } as const;

export interface ReturnPolicy {
    enabled: boolean;
    /** Days after delivery (`orders.date_completed_at`) during which a return may be requested. */
    windowDays: number;
}

/** The active shop's return policy, falling back to the defaults for unset keys. */
export async function readReturnPolicy(): Promise<ReturnPolicy> {
    const values = await new SettingsService().all(RETURNS_SETTINGS_GROUP);
    const enabled = typeof values.enabled === "boolean" ? values.enabled : RETURN_POLICY_DEFAULTS.enabled;
    const rawDays = Number(values.window_days);
    const windowDays = Number.isFinite(rawDays) && rawDays >= 0 ? Math.trunc(rawDays) : RETURN_POLICY_DEFAULTS.windowDays;
    return { enabled, windowDays };
}

/** Last moment a return can be requested for an order delivered at `deliveredAt`, or null when undelivered. */
export function returnDeadline(deliveredAt: DateTime | null | undefined, policy: ReturnPolicy): DateTime | null {
    if (!deliveredAt) return null;
    return deliveredAt.plus({ days: policy.windowDays });
}
