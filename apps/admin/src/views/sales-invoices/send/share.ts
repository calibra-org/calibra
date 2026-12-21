import type { SalesInvoice } from "#/lib/queries/sales-invoices";

/** Bale has no documented share address: its app opens and the text is on the clipboard (§6.4). */
export const BALE_URL = "https://web.bale.ai/";

/** How long the delivery state is watched after a send: every 3 s for a minute. */
export const SMS_POLL_MS = 3000;
export const SMS_POLL_FOR_MS = 60_000;

/** Whether the delivery can still change, so polling makes sense. */
export function isSmsSettled(sms: SalesInvoice["last_sms"]): boolean {
    return sms === null || sms.status === "delivered" || sms.status === "failed" || sms.status === "suppressed";
}
