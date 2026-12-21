"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { RecordCard } from "#/components/record/record-card";
import { StatusBadge } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { formatDate, formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useSalesInvoicesList } from "#/lib/queries/sales-invoices";
import { routes } from "#/lib/routes";
import { useCan } from "#/lib/shop/shop-context";
import { scopeFilter } from "#/lib/table-view";
import type { AdminCustomer } from "#/lib/types";
import { INVOICE_STATE_TONE, invoiceNumber } from "#/views/sales-invoices/shared/invoice-display";

const RECENT_INVOICES = 5;

interface Props {
    customer: AdminCustomer;
    locale: Locale;
}

/** «فاکتورها»: the customer's newest sales invoices; nothing at all for a customer who never had one. */
export function CustomerInvoicesCard(props: Props) {
    return useCan("sales_invoices.manage") ? <InvoicesCard {...props} /> : null;
}

function InvoicesCard({ customer, locale }: Props) {
    const t = useTranslations("Customers.detail.invoicesCard");
    const { data } = useSalesInvoicesList({
        query: {
            page: 1,
            limit: RECENT_INVOICES,
            filter: [{ field: "customer_id", op: "eq", value: customer.id }],
            filterOr: [],
            sort: [{ field: "created_at", dir: "desc" }],
        },
    });
    const rows = data?.data ?? [];
    if (rows.length === 0) return null;
    const allHref = routes.salesInvoices.list.generate(undefined, { filter: [scopeFilter("customer_id", customer.id)] });
    return (
        <RecordCard
            title={t("title")}
            action={
                <Button variant="ghost" size="sm" render={<Link href={allHref as never} />}>
                    {t("all", { count: formatNumber(data?.meta.total ?? rows.length, locale) })}
                </Button>
            }
            bodyClassName="py-1"
        >
            <ul className="-mx-4 flex flex-col divide-y divide-border-subtle">
                {rows.map((invoice) => {
                    const number = invoiceNumber(invoice);
                    return (
                        <li key={invoice.id}>
                            <Link
                                href={routes.salesInvoices.detail.generate({ id: invoice.id }) as never}
                                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 text-ui outline-none transition-colors duration-150 hover:bg-accent hover:duration-0 focus-visible:bg-accent sm:grid-cols-[9rem_minmax(0,1fr)_auto_7.5rem] motion-reduce:transition-none"
                            >
                                <span className="font-medium text-link tabular-nums">
                                    {number === null
                                        ? t("draft")
                                        : t(`number.${invoice.kind}`, { number: formatOrderNumber(number, locale) })}
                                </span>
                                <span className="order-3 col-span-2 text-meta text-muted-foreground sm:order-none sm:col-span-1 sm:text-ui">
                                    {invoice.created_at === null ? null : formatDate(invoice.created_at, locale)}
                                </span>
                                <span className="order-4 sm:order-none">
                                    <StatusBadge tone={INVOICE_STATE_TONE[invoice.state]}>
                                        {t(`status.${invoice.state}`)}
                                    </StatusBadge>
                                </span>
                                <span className="text-end font-medium tabular-nums">
                                    {formatMoney(invoice.grand_total, locale)}
                                </span>
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </RecordCard>
    );
}
