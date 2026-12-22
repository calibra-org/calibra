"use client";

import { FillPage } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsInteger, parseAsString, parseAsStringEnum, useQueryState } from "nuqs";

import { CountTabs } from "#/components/CountTabs";
import { DataTable } from "#/components/DataTable";
import { type EmptyFilterChip, EmptyState, pickEmptyIntent } from "#/components/empty-state";
import { PageHeader } from "#/components/PageHeader";
import { Button } from "#/components/ui/button";
import {
    DataGridCellAvatar,
    DataGridCellCount,
    DataGridCellDate,
    DataGridCellEmpty,
    DataGridCellEntity,
    DataGridCellId,
    DataGridCellMoney,
    DataGridCellStatus,
    DataGridCellText,
} from "#/components/ui/data-grid/cells";
import { SearchField } from "#/components/ui/search-field";
import { formatPhone } from "#/lib/customer-display";
import { formatNumber, formatOrderNumber } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { type AdminReturnRequest, RETURN_TABS, type ReturnTab, useReturnCounts, useReturnsList } from "#/lib/queries/returns";
import { returnStatusTone } from "#/lib/returns";
import { routes } from "#/lib/routes";
import { defaultSortFor } from "#/lib/table-view";

const PER_PAGE = 25;

/**
 * The return queue: status count tabs (stable, never shift), a search by return / order number,
 * and a table of requests with customer, items, reason and refund. Rows open the detail.
 */
export function ReturnsList() {
    const router = useRouter();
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
                <SearchField
                    value={q}
                    onValueChange={(next) => {
                        void setQ(next);
                        void setPage(1);
                    }}
                    placeholder={t("searchPlaceholder")}
                />
            </div>
            <DataTable<AdminReturnRequest>
                sort={{ column: "requested", direction: defaultSortFor("admin/returns").dir }}
                stackOnMobile
                onRowOpen={(row) => router.push(routes.returns.detail.generate({ id: row.id }) as never)}
                isRefetching={list.isPlaceholderData}
                page={meta ? { total: meta.total, limit: meta.limit } : undefined}
                getRowKey={(row) => row.id}
                rows={rows}
                isLoading={list.isPending}
                emptyState={
                    <ReturnsEmpty
                        tab={tab}
                        q={q}
                        onShowAll={() => {
                            void setTab("all");
                            void setPage(1);
                        }}
                        onClearSearch={() => {
                            void setQ("");
                            void setPage(1);
                        }}
                    />
                }
                columns={[
                    {
                        id: "number",
                        header: t("columns.number"),
                        card: "title",
                        /** «۱۰۰۱» (600, the row link) over the order it belongs to; folds in the order column. */
                        lines: 2,
                        cell: (row) => (
                            <DataGridCellId
                                value={row.return_number}
                                locale={locale}
                                href={routes.returns.detail.generate({ id: row.id })}
                                hash={false}
                                secondary={
                                    <Link
                                        href={routes.orders.detail.generate({ id: row.order_id })}
                                        className="tabular-nums underline-offset-4 hover:underline"
                                    >
                                        {t("forOrder", { number: formatOrderNumber(row.order_number ?? row.order_id, locale) })}
                                    </Link>
                                }
                            />
                        ),
                    },
                    {
                        id: "customer",
                        header: t("columns.customer"),
                        lines: 2,
                        cell: (row) =>
                            row.customer === null ? (
                                <DataGridCellEmpty />
                            ) : (
                                <DataGridCellEntity
                                    media={<DataGridCellAvatar name={row.customer.name} size={7} />}
                                    name={row.customer.name}
                                    anchor={false}
                                    secondary={
                                        row.customer.phone ? (
                                            <bdi dir="ltr" className="tabular-nums">
                                                {formatPhone(row.customer.phone, locale)}
                                            </bdi>
                                        ) : undefined
                                    }
                                />
                            ),
                    },
                    {
                        id: "items",
                        header: t("columns.items"),
                        cell: (row) => (
                            <DataGridCellCount value={row.item_count} locale={locale} emphasis={false} unit={t("itemUnit")} />
                        ),
                    },
                    {
                        id: "reason",
                        header: t("columns.reason"),
                        cell: (row) => <DataGridCellText value={t(`reasons.${row.reason}`)} />,
                    },
                    {
                        id: "status",
                        header: t("columns.status"),
                        cell: (row) => (
                            <DataGridCellStatus tone={returnStatusTone(row.status)}>
                                {t(`status.${row.status}`)}
                            </DataGridCellStatus>
                        ),
                    },
                    {
                        id: "refund",
                        header: t("columns.refund"),
                        cell: (row) => <DataGridCellMoney value={row.refund_amount} locale={locale} />,
                    },
                    {
                        id: "requested",
                        header: t("columns.requested"),
                        lines: 2,
                        cell: (row) => <DataGridCellDate value={row.requested_at} locale={locale} withTime />,
                    },
                ]}
            />
            {meta && meta.lastPage > 1 ? (
                <div className="flex items-center justify-center gap-3 text-ui">
                    <Button
                        variant="outline"
                        size="sm"
                        // oxlint-disable-next-line raayti/disabled-says-why -- already on the first page
                        disabled={page <= 1}
                        onClick={() => void setPage(page - 1)}
                    >
                        {t("previous")}
                    </Button>
                    <span className="text-muted-foreground">
                        {formatNumber(page, locale)} / {formatNumber(meta.lastPage, locale)}
                    </span>
                    <Button
                        variant="outline"
                        size="sm"
                        // oxlint-disable-next-line raayti/disabled-says-why -- already on the last page
                        disabled={page >= meta.lastPage}
                        onClick={() => void setPage(page + 1)}
                    >
                        {t("next")}
                    </Button>
                </div>
            ) : null}
        </FillPage>
    );
}

interface ReturnsEmptyProps {
    tab: ReturnTab;
    q: string;
    onShowAll: () => void;
    onClearSearch: () => void;
}

/**
 * The queue's empty states. No requests at all, or none waiting for review, is good news (all
 * clear, nothing to do). A status tab or a search that hides everything names itself and offers
 * the way back to every request.
 */
function ReturnsEmpty({ tab, q, onShowAll, onClearSearch }: ReturnsEmptyProps) {
    const t = useTranslations("Returns.emptyState");
    const tTabs = useTranslations("Returns.tabs");
    const tShared = useTranslations("EmptyState");
    const searching = q.trim().length > 0;
    const narrowedByTab = tab !== "all" && tab !== "requested";
    const intent = pickEmptyIntent({ filtered: searching || narrowedByTab, allClear: true });
    const filters: EmptyFilterChip[] = [];
    if (tab !== "all") filters.push({ key: "tab", label: tTabs(tab), onRemove: onShowAll });
    if (searching) filters.push({ key: "q", label: tShared("searchChip", { q }), onRemove: onClearSearch });

    if (intent === "all-clear") {
        const copy = tab === "requested" ? "pending" : "none";
        return (
            <EmptyState
                size="page"
                intent="all-clear"
                illustration="returns"
                title={t(`${copy}.title`)}
                description={t(`${copy}.description`)}
            />
        );
    }
    const showEverything = () => {
        onShowAll();
        if (searching) onClearSearch();
    };
    return (
        <EmptyState
            size="page"
            intent="no-results"
            illustration="returns"
            title={searching ? t("search.title", { q }) : t("status.title", { status: tTabs(tab) })}
            description={searching ? t("search.description") : t("status.description")}
            filters={filters}
            action={
                searching && tab === "all"
                    ? { label: tShared("clearSearch"), onClick: onClearSearch }
                    : { label: tShared("showAll"), onClick: showEverything }
            }
        />
    );
}
