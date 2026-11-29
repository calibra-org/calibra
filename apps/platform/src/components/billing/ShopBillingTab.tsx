"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { BillingDialogs, type BillingDialogState } from "#/components/billing/BillingDialogs";
import { InvoicesTable } from "#/components/billing/InvoicesTable";
import { PaymentsTable } from "#/components/billing/PaymentsTable";
import { SubscriptionCard } from "#/components/billing/SubscriptionCard";
import { Kbd } from "#/components/Kbd";
import { ListFrame } from "#/components/ListFrame";
import { Money } from "#/components/Money";
import { Field, InlineEmpty, SectionHeader } from "#/components/Panel";
import { Button } from "#/components/ui/button";
import { Plus, Receipt, Wallet } from "#/icons";
import { formatCalendarDate } from "#/lib/format";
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

            <div className="mission-panel flex flex-wrap items-center gap-x-8 gap-y-3 px-4 py-3">
                <dl className="flex flex-wrap gap-x-8 gap-y-3">
                    <Field label={t("balanceDue")}>
                        <Money
                            value={shop.billing.balance_due}
                            className={overdue ? "font-semibold text-danger" : "font-semibold"}
                        />
                    </Field>
                    <Field label={t("overdueSince")}>
                        {shop.billing.overdue_since ? (
                            <span className="text-danger">{formatCalendarDate(shop.billing.overdue_since, locale)}</span>
                        ) : (
                            <span className="text-muted-foreground/70">—</span>
                        )}
                    </Field>
                    <Field label={t("lastPayment")}>
                        {lastPayment ? (
                            <span className="inline-flex items-center gap-1.5">
                                <Money value={lastPayment.amount} />
                                <span className="text-muted-foreground">· {formatCalendarDate(lastPayment.paid_on, locale)}</span>
                            </span>
                        ) : (
                            <span className="text-muted-foreground/70">—</span>
                        )}
                    </Field>
                </dl>
                <span className="ms-auto flex gap-2">
                    <Button variant="outline" onClick={() => onDialog({ kind: "new", tenantId: shop.id, tenantName: shop.name })}>
                        <Plus className="size-4" aria-hidden="true" />
                        {t("newInvoice")}
                        <Kbd>I</Kbd>
                    </Button>
                    <Button disabled={!oldest} onClick={() => oldest && onDialog({ kind: "pay", invoiceId: oldest.id })}>
                        <Wallet className="size-4" aria-hidden="true" />
                        {t("recordPayment")}
                        <Kbd>P</Kbd>
                    </Button>
                </span>
            </div>

            <section className="flex flex-col gap-3">
                <SectionHeader title={t("invoices")} />
                <ListFrame
                    busy={invoices.isPlaceholderData}
                    rows={invoices.data?.data.length ?? 0}
                    meta={invoices.data?.meta}
                    pending={invoices.isPending}
                >
                    {!invoices.isPending && (invoices.data?.data.length ?? 0) === 0 ? (
                        <InlineEmpty icon={Receipt}>{t("noInvoices")}</InlineEmpty>
                    ) : (
                        <InvoicesTable
                            rows={invoices.data?.data ?? []}
                            loading={invoices.isPending}
                            showShop={false}
                            onDialog={onDialog}
                        />
                    )}
                </ListFrame>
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

            <section className="flex flex-col gap-3">
                <SectionHeader title={t("recentPayments")} />
                {!payments.isPending && (payments.data?.data.length ?? 0) === 0 ? (
                    <InlineEmpty icon={Wallet}>{t("noPayments")}</InlineEmpty>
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
