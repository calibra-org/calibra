"use client";

import { FillPage } from "@raayti/panel-kit";
import { toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import type { StatusTone } from "#/components/StatusBadge";
import { IconButton } from "#/components/ui/button";
import { type ColumnDef, DataTable, DEFAULT_LIMIT_OPTIONS } from "#/components/ui/data-grid";
import {
    DataGridCellCount,
    DataGridCellDate,
    DataGridCellEmpty,
    DataGridCellEntity,
    DataGridCellStatus,
    DataGridCellText,
    DataGridCellType,
} from "#/components/ui/data-grid/cells";
import { DataTableColumnHeader } from "#/components/ui/data-grid/data-table-column-header";
import { ProviderLogo, providerName } from "#/components/ui/provider-logo";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { RefreshCw } from "#/icons";
import { formatDateTime, formatNumber } from "#/lib/format";
import { type AdminMessageDelivery, useMessagesList } from "#/lib/queries/messages";
import { type TableViewFilter, type TableViewSort, useListSort } from "#/lib/table-view";

import { MESSAGE_CHANNEL_INDICATOR } from "./type-indicator";

type StatusFilter = "all" | AdminMessageDelivery["status"];
type ChannelFilter = "all" | AdminMessageDelivery["channel"];

const STATUSES: StatusFilter[] = ["all", "queued", "sent", "delivered", "failed", "suppressed"];
const CHANNELS: ChannelFilter[] = ["all", "sms", "email"];

function statusTone(status: AdminMessageDelivery["status"]): StatusTone {
    if (status === "delivered") return "success";
    if (status === "sent") return "info";
    if (status === "failed") return "danger";
    if (status === "queued") return "warning";
    return "neutral";
}

/** A queued SMS held by the shop's quiet hours: its release instant while still in the future. */
function heldUntilOf(row: AdminMessageDelivery): string | null {
    if (row.status !== "queued" || !row.scheduled_for) return null;
    return Date.parse(row.scheduled_for) > Date.now() ? row.scheduled_for : null;
}

/** Quiet hours are defined in Tehran time, so the release time is shown in Tehran time too. */
function formatTehranTime(iso: string, locale: Locale): string {
    return new Intl.DateTimeFormat(locale === "fa" ? "fa-IR" : "en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Tehran",
    }).format(new Date(iso));
}

/**
 * Admin "Sent messages" log: every SMS / email the messaging engine queued for this shop, newest
 * first, with delivery status, attempts and the provider's error. Recipients arrive masked from the
 * API. Status and channel filters compose into the TableView `filter[]` grammar; the list polls so
 * delivery reports show up live.
 */
export function MessagesLog() {
    const t = useTranslations("Messages");
    const locale = useLocale() as Locale;
    const [status, setStatus] = useState<StatusFilter>("all");
    const [channel, setChannel] = useState<ChannelFilter>("all");
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(20);
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
    const [visibility, setVisibility] = useState<Record<string, boolean>>({});
    const [sortWire, setSortWire] = useState<TableViewSort[]>([]);
    const writeSort = useCallback((next: TableViewSort[]) => {
        setSortWire(next);
        setPage(1);
    }, []);
    /** Newest first unless the operator flips the date column (`default-sorts.json`, the API's own). */
    const { sort, setSort } = useListSort(sortWire, writeSort, "admin/message_deliveries");

    const filter = useMemo(() => {
        const out: TableViewFilter[] = [];
        if (status !== "all") out.push({ field: "status", op: "eq", value: status });
        if (channel !== "all") out.push({ field: "channel", op: "eq", value: channel });
        return out;
    }, [status, channel]);

    const { data, isPending, isPlaceholderData, isError, refetch, isFetching } = useMessagesList({
        page,
        limit,
        filter,
        filterOr: [],
        sort: sortWire,
    });

    const columns = useMemo<ColumnDef<AdminMessageDelivery>[]>(
        () => [
            {
                id: "created_at",
                header: () => (
                    <DataTableColumnHeader columnId="created_at" title={t("col.created")} sort={sort} onSort={setSort} />
                ),
                /** «امروز» over «۱۴:۱۶»; the full date and time on hover. */
                meta: { lines: 2 },
                cell: ({ row }) => <DataGridCellDate value={row.original.created_at} locale={locale} withTime />,
            },
            {
                id: "channel",
                header: t("col.channel"),
                cell: ({ row }) => (
                    <DataGridCellType
                        indicator={MESSAGE_CHANNEL_INDICATOR[row.original.channel]}
                        label={t(`channel.${row.original.channel}`)}
                    />
                ),
            },
            {
                id: "provider",
                header: t("col.provider"),
                cell: ({ row }) => {
                    const code = row.original.provider;
                    if (!code) return <DataGridCellEmpty />;
                    return (
                        <DataGridCellEntity
                            media={<ProviderLogo code={code} size="sm" name={code} />}
                            name={providerName(code, locale) ?? code}
                            anchor={false}
                        />
                    );
                },
            },
            { id: "type", header: t("col.type"), cell: ({ row }) => <DataGridCellText value={t(`type.${row.original.type}`)} /> },
            {
                id: "recipient",
                header: t("col.recipient"),
                /** A masked phone reads in the locale's digits like every other number; an email stays Latin. */
                cell: ({ row }) => {
                    const recipient = row.original.recipient_masked;
                    const shown = locale === "fa" && !recipient.includes("@") ? toPersianDigits(recipient) : recipient;
                    return (
                        <bdi dir="ltr" className="block truncate tabular-nums [text-align:match-parent]" title={shown}>
                            {shown}
                        </bdi>
                    );
                },
            },
            {
                id: "status",
                header: t("col.status"),
                cell: ({ row }) => {
                    const heldUntil = heldUntilOf(row.original);
                    if (heldUntil) {
                        return (
                            <DataGridCellStatus tone="info" title={formatDateTime(heldUntil, locale)}>
                                {t("heldUntil", { time: formatTehranTime(heldUntil, locale) })}
                            </DataGridCellStatus>
                        );
                    }
                    return (
                        <DataGridCellStatus tone={statusTone(row.original.status)}>
                            {t(`status.${row.original.status}`)}
                        </DataGridCellStatus>
                    );
                },
            },
            {
                id: "attempts",
                header: t("col.attempts"),
                /** A retry is worth seeing: above one attempt the count turns warning (the row's attention accent). */
                cell: ({ row }) => (
                    <DataGridCellCount
                        value={row.original.attempts}
                        locale={locale}
                        emphasis={row.original.attempts > 1}
                        tone={row.original.attempts > 1 ? "warning" : undefined}
                    />
                ),
            },
            {
                id: "detail",
                header: t("col.detail"),
                cell: ({ row }) => {
                    const r = row.original;
                    const detail = r.error_message ?? r.subject ?? r.template ?? r.provider ?? "";
                    return (
                        <span className="block max-w-80 truncate text-muted-foreground" title={detail}>
                            {/** The status pill already says «ناموفق»; the code reads in the foreground, not a third red. */}
                            {r.error_code ? (
                                <bdi dir="ltr" className="me-1.5 font-medium text-foreground">
                                    {r.error_code}
                                </bdi>
                            ) : null}
                            {detail}
                        </span>
                    );
                },
            },
        ],
        [t, locale, sort, setSort],
    );

    /** Nothing failed (on any channel) is good news, not a dead end. */
    const noFailures = status === "failed" && channel === "all";
    const meta = data?.meta;
    const fmt = (value: number) => formatNumber(value, locale);
    return (
        <FillPage className="gap-3">
            <PageHeader title={t("title")} subtitle={t("subtitle")} />
            <DataTable
                data={data?.data ?? []}
                columns={columns}
                getRowId={(row) => String(row.id)}
                meta={{
                    page: meta?.page ?? page,
                    limit: meta?.limit ?? limit,
                    total: meta?.total ?? 0,
                    lastPage: meta?.lastPage ?? 1,
                }}
                limitOptions={DEFAULT_LIMIT_OPTIONS}
                onPageChange={setPage}
                onLimitChange={(next) => {
                    setLimit(next);
                    setPage(1);
                }}
                selectedIds={selected}
                onSelectedIdsChange={setSelected}
                sort={sort}
                onSortChange={setSort}
                columnVisibility={visibility}
                onColumnVisibilityChange={setVisibility}
                density="cozy"
                isLoading={isPending}
                isRefetching={isPlaceholderData}
                isError={isError}
                onRetry={() => void refetch()}
                hasActiveFilters={filter.length > 0 && !noFailures}
                onClearFilters={() => {
                    setStatus("all");
                    setChannel("all");
                    setPage(1);
                }}
                activeFilterChips={[
                    ...(status === "all"
                        ? []
                        : [{ key: "status", label: t(`status.${status}`), onRemove: () => setStatus("all") }]),
                    ...(channel === "all"
                        ? []
                        : [{ key: "channel", label: t(`channel.${channel}`), onRemove: () => setChannel("all") }]),
                ]}
                emptyIllustration="messages"
                emptyAllClear={noFailures}
                toolbar={
                    <div className="flex w-full flex-wrap items-center gap-3">
                        <SegmentedControl
                            aria-label={t("col.status")}
                            value={status}
                            onValueChange={(next) => {
                                setStatus(next);
                                setPage(1);
                            }}
                        >
                            {STATUSES.map((value) => (
                                <SegmentedControlItem key={value} value={value}>
                                    {value === "all" ? t("allStatuses") : t(`status.${value}`)}
                                </SegmentedControlItem>
                            ))}
                        </SegmentedControl>
                        <SegmentedControl
                            aria-label={t("col.channel")}
                            value={channel}
                            onValueChange={(next) => {
                                setChannel(next);
                                setPage(1);
                            }}
                        >
                            {CHANNELS.map((value) => (
                                <SegmentedControlItem key={value} value={value}>
                                    {value === "all" ? t("allChannels") : t(`channel.${value}`)}
                                </SegmentedControlItem>
                            ))}
                        </SegmentedControl>
                        <IconButton
                            size="sm"
                            className="ms-auto"
                            onClick={() => void refetch()}
                            disabled={isFetching}
                            aria-label={t("refresh")}
                        >
                            <RefreshCw aria-hidden />
                        </IconButton>
                    </div>
                }
                labels={{
                    empty: noFailures
                        ? { title: t("emptyFailed"), description: t("emptyFailedDescription") }
                        : { title: t("empty"), description: t("emptyDescription") },
                    filtered: { title: t("emptyFiltered"), description: t("emptyFilteredDescription") },
                    clearFiltersLabel: t("clearFilters"),
                    errorTitle: t("error"),
                    errorRetry: t("retry"),
                    pagination: {
                        rowsPerPage: t("pagination.rowsPerPage"),
                        showing: (from, to, total) =>
                            t("pagination.showing", { from: fmt(from), to: fmt(to), total: fmt(total) }),
                        selectedOf: (n, total) => t("pagination.selectedOf", { selected: fmt(n), total: fmt(total) }),
                        first: t("pagination.first"),
                        previous: t("pagination.previous"),
                        next: t("pagination.next"),
                        last: t("pagination.last"),
                        pageOf: (p, last) => t("pagination.pageOf", { page: fmt(p), lastPage: fmt(last) }),
                    },
                }}
                formatNumber={fmt}
            />
        </FillPage>
    );
}
