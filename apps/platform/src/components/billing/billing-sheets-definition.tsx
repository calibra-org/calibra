"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=billing.payment~<invoiceId>`: record a payment against one invoice. Page-scoped: every
 * billing list that opens it mounts `BillingDialogs`, which mounts the host.
 */
export const paymentSheet = defineSheet({
    id: "billing.payment",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./BillingDialogs"),
    exportName: "RecordPaymentSheet",
});

/** What the invoice editor opens on: a new invoice (optionally for one shop) or an existing draft. */
export type InvoiceSheetTarget = { mode: "new"; tenantId: number | null } | { mode: "edit"; id: number };

const ID = /^[1-9]\d{0,17}$/;

function parseInvoiceTarget(entity: string): InvoiceSheetTarget | null {
    if (entity === "new") return { mode: "new", tenantId: null };
    const [kind, raw = ""] = entity.split(":");
    if (!ID.test(raw)) return null;
    if (kind === "new") return { mode: "new", tenantId: Number(raw) };
    return kind === "edit" ? { mode: "edit", id: Number(raw) } : null;
}

function serializeInvoiceTarget(target: InvoiceSheetTarget): string {
    if (target.mode === "edit") return `edit:${target.id}`;
    return target.tenantId === null ? "new" : `new:${target.tenantId}`;
}

/** `?sheets=billing.invoice~new` · `~new:<shopId>` · `~edit:<invoiceId>`: the invoice editor. */
export const invoiceSheet = defineSheet({
    id: "billing.invoice",
    params: sheetParams.custom<InvoiceSheetTarget>({
        parse: parseInvoiceTarget,
        serialize: serializeInvoiceTarget,
        example: { mode: "new", tenantId: 1 },
    }),
    scope: "page",
    load: () => import("./BillingDialogs"),
    exportName: "NewInvoiceSheet",
    shell: { size: "lg" },
});
