import type { SalesInvoice, SalesInvoiceEvent } from "#/lib/queries/sales-invoices";

/** A row of «تاریخچه»: a stored event, or the derived moment the payment window closed. */
export type HistoryRow = { kind: "event"; at: string; event: SalesInvoiceEvent } | { kind: "expired"; at: string };

/**
 * The events with a «منقضی شد» row where the current window closed: expiry is derived, never written
 * (§6.5). A paid or cancelled document did not expire, whatever its deadline says.
 */
export function historyRows(
    events: readonly SalesInvoiceEvent[],
    invoice: Pick<SalesInvoice, "state" | "expires_at">,
): HistoryRow[] {
    const rows: HistoryRow[] = events.flatMap((event) =>
        event.occurred_at === null ? [] : [{ kind: "event" as const, at: event.occurred_at, event }],
    );
    if (invoice.state === "expired" && invoice.expires_at !== null) rows.push({ kind: "expired", at: invoice.expires_at });
    return rows;
}

/** What an `updated` event changed, in the words of `SalesInvoices.changed`. */
const FIELD_LABEL: Record<string, string> = {
    kind: "kind",
    buyer: "buyer",
    customer_id: "buyer",
    address: "address",
    lines: "lines",
    discount: "discount",
    shipping: "shipping",
    tax_enabled: "tax",
    prices_include_tax: "tax",
    notes_customer: "notes",
};

export interface UpdateSummary {
    fields: string[];
    grandTotal: [number, number] | null;
}

export function updateSummary(payload: SalesInvoiceEvent["payload"]): UpdateSummary {
    const changes = (payload.changes ?? {}) as { fields?: unknown; grand_total?: unknown };
    const raw = Array.isArray(changes.fields) ? changes.fields : [];
    const fields = [...new Set(raw.flatMap((field) => FIELD_LABEL[String(field)] ?? []))];
    const total = changes.grand_total;
    const pair = Array.isArray(total) && total.length === 2 ? ([Number(total[0]), Number(total[1])] as [number, number]) : null;
    return { fields, grandTotal: pair };
}

const PAY_FAILURE: Record<string, string> = {
    psp_cancelled: "cancelled",
    psp_failed: "declined",
    psp_not_paid: "declined",
    psp_rejected: "declined",
    verify_failed: "declined",
    amount_mismatch: "amount",
    gateway_timeout: "gateway",
    gateway_unreachable: "gateway",
    gateway_server_error: "gateway",
    gateway_invalid_response: "gateway",
    gateway_error: "gateway",
    gateway_not_configured: "setup",
    gateway_not_implemented: "setup",
    gateway_sandbox_in_production: "setup",
};

/** The engine's reason code as a key under `SalesInvoices.payment.reasons`. */
export function payFailureKey(code: unknown): string {
    return (typeof code === "string" ? PAY_FAILURE[code] : undefined) ?? "unknown";
}
