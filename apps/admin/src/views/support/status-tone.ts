import type { StatusTone } from "#/components/StatusBadge";
import type { SupportShopStatus } from "#/lib/queries/support";

/**
 * One tone per shop-facing ticket status (`docs/support.md` §4 "Customer-facing status map";
 * design-system §6.7): «منتظر پاسخ شما» is the one that asks for the member, so it is the warning;
 * solved is good news; waiting on support and closed stay calm.
 */
export const SUPPORT_STATUS_TONE: Record<SupportShopStatus, StatusTone> = {
    awaiting_support: "neutral",
    in_progress: "info",
    awaiting_you: "warning",
    solved: "success",
    closed: "neutral",
};

export function supportStatusTone(status: SupportShopStatus): StatusTone {
    return SUPPORT_STATUS_TONE[status] ?? "neutral";
}
