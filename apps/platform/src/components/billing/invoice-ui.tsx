"use client";

import { useTranslations } from "next-intl";

import { type PillTone, StatusPill } from "#/components/StatusPill";
import { cn } from "#/lib/utils";

export type DerivedInvoiceState = "draft" | "open" | "in_grace" | "overdue" | "flagged" | "paid" | "void" | "uncollectible";

/** Derived invoice state → pill tone (§6.0). The text label always accompanies the colour. */
export function derivedInvoiceTone(state: string): PillTone {
    switch (state) {
        case "open":
            return "info";
        case "in_grace":
        case "overdue":
            return "warning";
        case "flagged":
            return "danger";
        case "paid":
            return "success";
        default:
            return "neutral";
    }
}

/** Invoice state pill; void / uncollectible render struck through so they read as closed. */
export function InvoiceStatePill({ state }: { state: string }) {
    const t = useTranslations("Invoices");
    const struck = state === "void" || state === "uncollectible";
    return (
        <span className={cn(struck && "line-through decoration-muted-foreground/60")}>
            <StatusPill tone={derivedInvoiceTone(state)}>{t(`state_${state as DerivedInvoiceState}`)}</StatusPill>
        </span>
    );
}

/** LTR island for invoice numbers, references, card numbers and IBANs (§6.0). */
export function Ltr({ children, className }: { children: React.ReactNode; className?: string }) {
    return (
        <span dir="ltr" className={cn("inline-block text-start font-mono tabular-nums", className)}>
            {children}
        </span>
    );
}

/** Absolute print URL for a new tab (locale-prefixed so the tab keeps the operator's language). */
export function invoicePrintUrl(locale: string, id: number): string {
    return `/${locale}/billing/invoices/${id}/print`;
}
