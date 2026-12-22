"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { formatMoney } from "#/lib/format";

import { InvoiceCustomerCard } from "./customer-card";
import { InvoiceItemsCard } from "./items-card";
import type { InvoiceBlocker } from "./sales-invoice-form";
import { InvoiceShippingCard } from "./shipping-card";
import { InvoiceDocumentCard, InvoiceNotesCard, InvoiceTotalsCard } from "./side-cards";
import type { InvoiceEditor } from "./use-invoice-editor";

/** Holds the cards still while a save is in flight, so nothing typed then is lost to its answer. */
function Locked({ locked, children }: { locked: boolean; children: ReactNode }) {
    return (
        <div className="contents" inert={locked}>
            {children}
        </div>
    );
}

/** The main column, in the order the phone call goes: who, what, how it gets there, notes. */
export function InvoiceEditorMain({
    editor,
    taxRateBp,
    focusPhone = false,
    locked = editor.saving,
}: {
    editor: InvoiceEditor;
    taxRateBp: number;
    focusPhone?: boolean;
    locked?: boolean;
}) {
    return (
        <Locked locked={locked}>
            <InvoiceCustomerCard editor={editor} focusPhone={focusPhone} />
            <InvoiceItemsCard editor={editor} taxRateBp={taxRateBp} />
            <InvoiceShippingCard editor={editor} />
            <InvoiceNotesCard editor={editor} />
        </Locked>
    );
}

export function InvoiceEditorAside({ editor, locked = editor.saving }: { editor: InvoiceEditor; locked?: boolean }) {
    return (
        <Locked locked={locked}>
            <InvoiceDocumentCard editor={editor} />
            <InvoiceTotalsCard editor={editor} />
        </Locked>
    );
}

/** The sentence a blocked button explains itself with. */
export function useBlockerText(): (blocker: InvoiceBlocker) => string {
    const t = useTranslations("SalesInvoices.blocked");
    return (blocker) => t(blocker.key, { name: blocker.name ?? "" });
}

/** A switch that says why it is off: the tooltip shows only while there is a reason. Buttons take `disabledReason` instead. */
export function WithReason({ reason, children }: { reason: string | null; children: ReactNode }) {
    if (reason === null) return children;
    return (
        <Tooltip>
            <TooltipTrigger render={<span className="inline-flex" data-testid="invoice-blocked-reason" />}>
                {children}
            </TooltipTrigger>
            <TooltipContent>{reason}</TooltipContent>
        </Tooltip>
    );
}

/**
 * The phone's bottom bar: the payable amount and the primary, always in reach (§6.3). It takes its own
 * space at the end of the page, so it never covers the last card.
 */
export function InvoicePhoneBar({ editor, children }: { editor: InvoiceEditor; children: ReactNode }) {
    const t = useTranslations("SalesInvoices.totals");
    const locale = useLocale() as Locale;
    const total = editor.totals.computation?.grandTotal ?? null;
    return (
        <div
            data-testid="invoice-phone-bar"
            className="sticky -bottom-4 z-(--z-sticky) -mx-4 -mb-4 flex items-center justify-between gap-3 border-border border-t bg-card px-4 py-2.5 md:hidden"
        >
            <span className="flex min-w-0 flex-col">
                <span className="text-meta text-muted-foreground">{t("payable")}</span>
                <span className="truncate font-semibold text-foreground text-heading tabular-nums">
                    {total === null ? "—" : formatMoney(total, locale)}
                </span>
            </span>
            {children}
        </div>
    );
}
