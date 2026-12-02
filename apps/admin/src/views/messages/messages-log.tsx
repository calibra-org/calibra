"use client";

import { FillPage } from "@raayti/panel-kit";
import { toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { Badge } from "#/components/ui/badge";
import { IconButton } from "#/components/ui/button";
import { type ColumnDef, DataTable, DEFAULT_LIMIT_OPTIONS } from "#/components/ui/data-grid";
import { ProviderLogo, providerName } from "#/components/ui/provider-logo";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Mail, MessageSquare, RefreshCw } from "#/icons";
import { formatDateTime, formatNumber } from "#/lib/format";
import { type AdminMessageDelivery, useMessagesList } from "#/lib/queries/messages";
import type { TableViewFilter } from "#/lib/table-view";

type StatusFilter = "all" | AdminMessageDelivery["status"];
type ChannelFilter = "all" | AdminMessageDelivery["channel"];

const STATUSES: StatusFilter[] = ["all", "queued", "sent", "delivered", "failed", "suppressed"];
const CHANNELS: ChannelFilter[] = ["all", "sms", "email"];

function statusTone(status: AdminMessageDelivery["status"]): "default" | "info" | "success" | "warning" | "danger" {
    if (status === "delivered") return "success";
    if (status === "sent") return "info";
    if (status === "failed") return "danger";
    if (status === "queued") return "warning";
    return "default";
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
        sort: [],
    });

    const columns = useMemo<ColumnDef<AdminMessageDelivery>[]>(
        () => [
            {
                id: "created_at",
                header: t("col.created"),
                cell: ({ row }) => (
                    <span className="whitespace-nowrap text-muted-foreground">
                        {row.original.created_at ? formatDateTime(row.original.created_at, locale) : "—"}
                    </span>
                ),
            },
            {
                id: "channel",
                header: t("col.channel"),
                cell: ({ row }) => (
                    <span className="inline-flex items-center gap-1.5">
                        {row.original.channel === "sms" ? (
                            <MessageSquare className="size-3.5 text-muted-foreground" aria-hidden />
                        ) : (
                            <Mail className="size-3.5 text-muted-foreground" aria-hidden />
                        )}
                        {t(`channel.${row.original.channel}`)}
                    </span>
                ),
            },
            {
                id: "provider",
                header: t("col.provider"),
                cell: ({ row }) => {
                    const code = row.original.provider;
                    if (!code) return <span className="text-muted-foreground">—</span>;
                    return (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <ProviderLogo code={code} size="sm" name={code} />
                            {providerName(code, locale) ?? code}
                        </span>
                    );
                },
            },
            { id: "type", header: t("col.type"), cell: ({ row }) => t(`type.${row.original.type}`) },
            {
                id: "recipient",
                header: t("col.recipient"),
                /** A masked phone reads in the locale's digits like every other number; an email stays Latin. */
                cell: ({ row }) => {
                    const recipient = row.original.recipient_masked;
                    const shown = locale === "fa" && !recipient.includes("@") ? toPersianDigits(recipient) : recipient;
                    return (
                        <bdi dir="ltr" className="whitespace-nowrap tabular-nums">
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
                            <Badge variant="secondary" tone="info" dot tinted title={formatDateTime(heldUntil, locale)}>
                                {t("heldUntil", { time: formatTehranTime(heldUntil, locale) })}
                            </Badge>
                        );
                    }
                    return (
                        <Badge variant="secondary" tone={statusTone(row.original.status)} dot tinted>
                            {t(`status.${row.original.status}`)}
                        </Badge>
                    );
                },
            },
            {
                id: "attempts",
                header: t("col.attempts"),
                cell: ({ row }) => formatNumber(row.original.attempts, locale),
            },
            {
                id: "detail",
                header: t("col.detail"),
                cell: ({ row }) => {
                    const r = row.original;
                    const detail = r.error_message ?? r.subject ?? r.template ?? r.provider ?? "";
                    return (
                        <span className="line-clamp-1 max-w-80 text-muted-foreground text-meta" title={detail}>
                            {r.error_code ? <span className="me-1 font-medium text-danger">{r.error_code}</span> : null}
                            {detail}
                        </span>
                    );
                },
            },
        ],
        [t, locale],
    );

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
                columnVisibility={visibility}
                onColumnVisibilityChange={setVisibility}
                density="cozy"
                isLoading={isPending}
                isRefetching={isPlaceholderData}
                isError={isError}
                onRetry={() => void refetch()}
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
                    empty: { title: t("empty") },
                    filtered: { title: t("emptyFiltered") },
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
