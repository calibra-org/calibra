"use client";

import { useTranslations } from "next-intl";

import { Code } from "#/components/Code";
import { type PillTone, StatusPill } from "#/components/StatusPill";
import { routes } from "#/lib/routes";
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
        <span className={cn(struck && "line-through decoration-faint")}>
            <StatusPill tone={derivedInvoiceTone(state)}>{t(`state_${state as DerivedInvoiceState}`)}</StatusPill>
        </span>
    );
}

/**
 * LTR island for invoice numbers, references, card numbers and IBANs (§6.0) — the console's `Code`
 * chip; `bare` for emails and other values that read as plain text.
 */
export function Ltr({ children, className, bare }: { children: React.ReactNode; className?: string; bare?: boolean }) {
    return (
        <Code bare={bare} className={className}>
            {children}
        </Code>
    );
}

/** Absolute print URL for a new tab (locale-prefixed so the tab keeps the operator's language). */
export function invoicePrintUrl(locale: string, id: number): string {
    return `/${locale}${routes.billing.invoicePrint.generate({ id })}`;
}
