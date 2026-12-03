import type { StatusTone } from "#/components/StatusBadge";
import type { AdminDealStatus } from "#/lib/queries/marketing";

/** A deal status's pill tone (list cells and the deal sheet header). */
export const DEAL_STATUS_TONE: Record<AdminDealStatus, StatusTone> = {
    live: "success",
    scheduled: "info",
    sold_out: "warning",
    ended: "neutral",
    inactive: "neutral",
};
