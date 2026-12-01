"use client";

import { FillPage } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsInteger, parseAsString, parseAsStringEnum, useQueryState } from "nuqs";

import { CountTabs } from "#/components/CountTabs";
import { DataTable } from "#/components/DataTable";
import { PageHeader } from "#/components/PageHeader";
import { StatusBadge } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { RotateCcw } from "#/icons";
import { formatDateTime, formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { type AdminReturnRequest, RETURN_TABS, type ReturnTab, useReturnCounts, useReturnsList } from "#/lib/queries/returns";
import { returnStatusTone } from "#/lib/returns";

const PER_PAGE = 25;

/**
 * The return queue: status count tabs (stable, never shift), a search by return / order number,
 * and a table of requests with customer, items, reason and refund. Rows open the detail.
 */
export function ReturnsList() {
    const t = useTranslations("Returns");
    const locale = useLocale() as Locale;
    const [tab, setTab] = useQueryState("tab", parseAsStringEnum<ReturnTab>(RETURN_TABS).withDefault("all"));
    const [page, setPage] = useQueryState("page", parseAsInteger.withDefault(1));
    const [q, setQ] = useQueryState("q", parseAsString.withDefault(""));
    const counts = useReturnCounts();
    const list = useReturnsList({ tab, page, limit: PER_PAGE, q });
    const rows = list.data?.data ?? [];
    const meta = list.data?.meta;

    return (
        <FillPage className="gap-3">
            <PageHeader title={t("title")} subtitle={t("subtitle")} />
            <CountTabs
                tabs={RETURN_TABS.map((key) => ({ key, label: t(`tabs.${key}`), count: counts.data?.[key] }))}
                value={tab}
                onChange={(next) => {
                    void setTab(next);
                    void setPage(1);
                }}
                locale={locale}
                aria-label={t("title")}
            />
            {/** The toolbar row under the tabs (spec §6.2): search at the inline start, one height. */}
            <div className="flex items-center gap-2">
                <Input
                    type="search"
                    value={q}
                    onChange={(e) => {
                        void setQ(e.target.value);
                        void setPage(1);
                    }}
                    placeholder={t("searchPlaceholder")}
                    aria-label={t("searchPlaceholder")}
                    className="h-7 w-full sm:w-60"
                />
            </div>
            <DataTable<AdminReturnRequest>
                stackOnMobile
                isRefetching={list.isPlaceholderData}
                page={meta ? { total: meta.total, limit: meta.limit } : undefined}
                getRowKey={(row) => row.id}
                rows={rows}
                emptyState={
                    <div className="flex max-w-80 flex-col items-center gap-2 text-center text-muted-foreground text-ui">
                        <RotateCcw className="size-5" aria-hidden="true" />
                        {list.isPending ? t("loading") : t("empty")}
                    </div>
                }
                columns={[
                    {
                        id: "number",
                        header: t("columns.number"),
                        card: "title",
                        cell: (row) => (
                            <Link
                                href={`/returns/${row.id}`}
                                className="font-medium text-foreground underline-offset-4 hover:underline"
                            >
                                {t("number", { number: formatOrderNumber(row.return_number, locale) })}
                            </Link>
                        ),
                    },
                    {
                        id: "order",
                        header: t("columns.order"),
                        cell: (row) => (
                            <Link href={`/orders/${row.order_id}`} className="hover:underline">
                                #{formatOrderNumber(row.order_number ?? row.order_id, locale)}
                            </Link>
                        ),
                    },
                    { id: "customer", header: t("columns.customer"), cell: (row) => row.customer?.name || "—" },
                    {
                        id: "items",
                        header: t("columns.items"),
                        cell: (row) => t("itemCount", { count: row.item_count, formatted: formatNumber(row.item_count, locale) }),
                    },
                    { id: "reason", header: t("columns.reason"), cell: (row) => t(`reasons.${row.reason}`) },
                    {
                        id: "status",
                        header: t("columns.status"),
                        cell: (row) => <StatusBadge tone={returnStatusTone(row.status)}>{t(`status.${row.status}`)}</StatusBadge>,
                    },
                    {
                        id: "refund",
                        header: t("columns.refund"),
                        cell: (row) => (row.refund_amount === null ? "—" : formatMoney(row.refund_amount, locale)),
                    },
                    {
                        id: "requested",
                        header: t("columns.requested"),
                        cell: (row) => (row.requested_at ? formatDateTime(row.requested_at, locale) : "—"),
                    },
                ]}
            />
            {meta && meta.lastPage > 1 ? (
                <div className="flex items-center justify-center gap-3 text-ui">
                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => void setPage(page - 1)}>
                        {t("previous")}
                    </Button>
                    <span className="text-muted-foreground">
                        {formatNumber(page, locale)} / {formatNumber(meta.lastPage, locale)}
                    </span>
                    <Button variant="outline" size="sm" disabled={page >= meta.lastPage} onClick={() => void setPage(page + 1)}>
                        {t("next")}
                    </Button>
                </div>
            ) : null}
        </FillPage>
    );
}
