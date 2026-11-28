"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { BillingDialogs, type BillingDialogState } from "#/components/billing/BillingDialogs";
import { InvoicesTable } from "#/components/billing/InvoicesTable";
import { PaymentsTable } from "#/components/billing/PaymentsTable";
import { SubscriptionCard } from "#/components/billing/SubscriptionCard";
import { Button } from "#/components/ui/button";
import { Plus, Wallet } from "#/icons";
import { formatCalendarDate, formatMoneyExact } from "#/lib/format";
import { useInvoices, usePayments } from "#/lib/queries";
import type { InvoiceListItem, TenantDetail } from "#/lib/types";

/** The oldest open invoice — what "Record payment" (and the `P` shortcut) pays against. */
export function oldestOpenInvoice(rows: InvoiceListItem[]): InvoiceListItem | null {
    const open = rows.filter((r) => r.status === "open");
    open.sort((a, b) => (a.due_at ?? "").localeCompare(b.due_at ?? ""));
    return open[0] ?? null;
}

/**
 * Shop detail → Billing tab (§6.4): subscription card, balance strip, the shop's invoices and its
 * latest payments, with "New invoice" and "Record payment" (against the oldest open invoice).
 */
export function ShopBillingTab({
    shop,
    dialog,
    onDialog,
}: {
    shop: TenantDetail;
    dialog: BillingDialogState;
    onDialog: (state: BillingDialogState) => void;
}) {
    const t = useTranslations("Billing");
    const locale = useLocale();
    const [page, setPage] = useState(1);
    const invoices = useInvoices({ page, limit: 20 }, shop.id);
    const openInvoices = useInvoices({ page: 1, tab: "open", limit: 50 }, shop.id);
    const payments = usePayments({ page: 1, tenantId: shop.id, limit: 10 });
    const oldest = oldestOpenInvoice(openInvoices.data?.data ?? []);
    const lastPayment = payments.data?.data.find((p) => p.status === "recorded") ?? null;
    const overdue = shop.billing.overdue_since !== null;

    return (
        <div className="flex flex-col gap-5">
            <SubscriptionCard tenantId={shop.id} shopArchived={shop.status === "archived"} />

            <div className="mission-panel flex flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3 text-sm">
                <span>
                    <span className="text-muted-foreground">{t("balanceDue")}: </span>
                    <strong className={overdue ? "text-danger tabular-nums" : "tabular-nums"}>
                        {formatMoneyExact(shop.billing.balance_due, locale)}
                    </strong>
                </span>
                <span>
                    <span className="text-muted-foreground">{t("overdueSince")}: </span>
                    {shop.billing.overdue_since ? formatCalendarDate(shop.billing.overdue_since, locale) : "—"}
                </span>
                <span>
                    <span className="text-muted-foreground">{t("lastPayment")}: </span>
                    {lastPayment
                        ? `${formatMoneyExact(lastPayment.amount, locale)} · ${formatCalendarDate(lastPayment.paid_on, locale)}`
                        : "—"}
                </span>
                <span className="ms-auto flex gap-2">
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onDialog({ kind: "new", tenantId: shop.id, tenantName: shop.name })}
                    >
                        <Plus className="size-3.5" aria-hidden="true" />
                        {t("newInvoice")}
                        <kbd className="hidden font-mono text-[10px] text-muted-foreground md:inline">I</kbd>
                    </Button>
                    <Button
                        size="sm"
                        disabled={!oldest}
                        onClick={() => oldest && onDialog({ kind: "pay", invoiceId: oldest.id })}
                    >
                        <Wallet className="size-3.5" aria-hidden="true" />
                        {t("recordPayment")}
                        <kbd className="hidden font-mono text-[10px] opacity-70 md:inline">P</kbd>
                    </Button>
                </span>
            </div>

            <section className="flex flex-col gap-2">
                <h3 className="font-medium text-sm">{t("invoices")}</h3>
                {!invoices.isPending && (invoices.data?.data.length ?? 0) === 0 ? (
                    <p className="text-muted-foreground text-sm">{t("noInvoices")}</p>
                ) : (
                    <InvoicesTable
                        rows={invoices.data?.data ?? []}
                        loading={invoices.isPending}
                        showShop={false}
                        onDialog={onDialog}
                    />
                )}
                {invoices.data && invoices.data.meta.lastPage > 1 ? (
                    <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                            {t("prev")}
                        </Button>
                        <Button
                            size="sm"
                            variant="outline"
                            disabled={page >= invoices.data.meta.lastPage}
                            onClick={() => setPage(page + 1)}
                        >
                            {t("more")}
                        </Button>
                    </div>
                ) : null}
            </section>

            <section className="flex flex-col gap-2">
                <h3 className="font-medium text-sm">{t("recentPayments")}</h3>
                {!payments.isPending && (payments.data?.data.length ?? 0) === 0 ? (
                    <p className="text-muted-foreground text-sm">{t("noPayments")}</p>
                ) : (
                    <PaymentsTable
                        rows={payments.data?.data ?? []}
                        loading={payments.isPending}
                        showShop={false}
                        onDialog={onDialog}
                    />
                )}
            </section>

            <BillingDialogs state={dialog} onClose={() => onDialog(null)} />
        </div>
    );
}
