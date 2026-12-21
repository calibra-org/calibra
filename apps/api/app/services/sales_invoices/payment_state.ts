import { PaymentAttemptStatus } from "#enums/payment_attempt_status";
import type SalesInvoice from "#models/sales_invoice";
import { currentTrx } from "#services/tenant_context";

/**
 * The payment side of a document (`docs/invoices.md` §2.2): the order it pays through and that
 * order's latest attempt. **Paying** is derived from them, never from a timer: an open document whose
 * order is `pending` with its latest attempt `initiated` or `awaiting_callback`. The engine may leave
 * an attempt waiting for longer than any fixed lock, so only the attempt itself says when it ended.
 */

/** Attempt statuses that mean the customer's payment is still live. */
const LIVE_ATTEMPT_STATUSES: readonly string[] = [PaymentAttemptStatus.Initiated, PaymentAttemptStatus.AwaitingCallback];

export interface SalesInvoicePaymentState {
    paying: boolean;
    /**
     * The order is paid but the document is still `open`: the gateway verified and the paid listener
     * (or the sweep) has not caught up (§4.6). It reads as paid and nothing may change it.
     */
    settled: boolean;
    /** The order the document pays through (`{ id, number, status }`), once the pay click built it. */
    order: { id: number; number: number; status: string } | null;
    /** The order's latest payment attempt. */
    payment: { status: string; reason: string | null; gateway_code: string | null } | null;
    /** That attempt as the pay click and «بررسی پرداخت» address it. Internal, never in an answer. */
    attempt: { id: number; idempotencyKey: string | null } | null;
}

const NONE: SalesInvoicePaymentState = { paying: false, settled: false, order: null, payment: null, attempt: null };

/** The payment state of each document, keyed by document id: one query for the documents that have an order. */
export async function paymentStates(invoices: readonly SalesInvoice[]): Promise<Map<number, SalesInvoicePaymentState>> {
    const out = new Map<number, SalesInvoicePaymentState>();
    const withOrder = invoices.filter((invoice) => invoice.orderId !== null && invoice.orderId !== undefined);
    for (const invoice of invoices) out.set(Number(invoice.id), NONE);
    if (withOrder.length === 0) return out;

    const orderIds = withOrder.map((invoice) => Number(invoice.orderId));
    const result = await currentTrx().rawQuery<{
        rows: Array<{
            id: string | number;
            order_number: string | number;
            status: string;
            date_paid_at: Date | string | null;
            attempt_id: string | number | null;
            idempotency_key: string | null;
            attempt_status: string | null;
            error_code: string | null;
            gateway_code: string | null;
        }>;
    }>(
        // oxlint-disable-next-line raayti/orders-listed-scope -- the document reads its own order, paid or not
        `SELECT o.id, o.order_number, o.status, o.date_paid_at,
                pa.id AS attempt_id, pa.idempotency_key, pa.status AS attempt_status, pa.error_code, pa.gateway_code_snapshot AS gateway_code
           FROM orders o
           LEFT JOIN LATERAL (
                SELECT id, idempotency_key, status, error_code, gateway_code_snapshot
                  FROM payment_attempts
                 WHERE payment_attempts.order_id = o.id
                 ORDER BY payment_attempts.id DESC
                 LIMIT 1
           ) pa ON true
          WHERE o.id = ANY (?::bigint[])`,
        [orderIds],
    );
    const byOrder = new Map(result.rows.map((row) => [Number(row.id), row]));
    for (const invoice of withOrder) {
        const row = byOrder.get(Number(invoice.orderId));
        if (!row) continue;
        const live = row.attempt_status !== null && LIVE_ATTEMPT_STATUSES.includes(row.attempt_status);
        out.set(Number(invoice.id), {
            paying: invoice.status === "open" && row.status === "pending" && live,
            settled: invoice.status === "open" && row.date_paid_at !== null,
            order: { id: Number(row.id), number: Number(row.order_number), status: row.status },
            payment:
                row.attempt_status === null
                    ? null
                    : { status: row.attempt_status, reason: row.error_code, gateway_code: row.gateway_code },
            attempt: row.attempt_id === null ? null : { id: Number(row.attempt_id), idempotencyKey: row.idempotency_key },
        });
    }
    return out;
}
