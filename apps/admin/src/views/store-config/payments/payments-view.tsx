"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { DataTable } from "#/components/DataTable";
import { StatusBadge } from "#/components/StatusBadge";
import { Button, IconButton } from "#/components/ui/button";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { Skeleton } from "#/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "#/components/ui/tooltip";
import { Info, Pencil } from "#/icons";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { usePaymentGateways } from "#/lib/queries/payments";
import type { AdminPaymentGateway } from "#/lib/types";

import { BooleanMark, CodeChip } from "../table-cells";

/**
 * Payment-gateways table — the store-config screen listing every PSP the platform recognises for the
 * tenant. Subscribes to the shared `usePaymentGateways` hook (same-origin proxy) and renders a
 * skeleton while loading and a retry-able error state on failure. `"stub"` rows surface a warning
 * badge + tooltip; live rows show enabled/disabled.
 */
export function PaymentsView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Payments");
    const commonT = useTranslations("Common");
    const { data, isPending, refetch } = usePaymentGateways();
    const cols = t.raw("table") as Record<string, string>;

    const stubBadge = t("stub.badge");
    const stubTooltip = t("stub.tooltip");

    if (isPending) {
        return (
            <div className="flex flex-col gap-3">
                {["a", "b", "c", "d", "e", "f"].map((row) => (
                    <Skeleton key={row} className="h-12 w-full rounded-md" />
                ))}
            </div>
        );
    }

    if (data === undefined) {
        return (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-12 text-center">
                <p className="text-muted-foreground text-sm">{commonT("errorLoading")}</p>
                <Button variant="outline" size="sm" onClick={() => refetch()}>
                    {commonT("retry")}
                </Button>
            </div>
        );
    }

    return (
        <TooltipProvider>
            <DataTable<AdminPaymentGateway>
                columns={[
                    {
                        id: "title",
                        header: cols.title,
                        card: "title",
                        cell: (row) => (
                            <div className="flex items-center gap-2.5">
                                <ProviderLogo code={row.code} size="lg" name={row.title[locale]} />
                                <div className="flex min-w-0 flex-col">
                                    <Link
                                        href={`/payments/${row.code}` as never}
                                        className="w-fit font-medium hover:underline focus-visible:underline"
                                    >
                                        {row.title[locale]}
                                    </Link>
                                    {row.devOnly ? (
                                        <span className="w-fit">
                                            <StatusBadge tone="info">{t("devOnly.badge")}</StatusBadge>
                                        </span>
                                    ) : (
                                        <span className="text-muted-foreground text-xs">{row.description[locale]}</span>
                                    )}
                                </div>
                            </div>
                        ),
                    },
                    {
                        id: "code",
                        header: cols.code,
                        cell: (row) => <CodeChip>{row.code}</CodeChip>,
                    },
                    {
                        id: "status",
                        header: cols.status,
                        cell: (row) =>
                            row.implementationStatus === "stub" ? (
                                <Tooltip>
                                    <TooltipTrigger
                                        className="inline-flex cursor-help items-center gap-1"
                                        aria-label={stubTooltip}
                                    >
                                        <StatusBadge tone="warning">{stubBadge}</StatusBadge>
                                        <Info className="size-3 text-muted-foreground" aria-hidden="true" />
                                    </TooltipTrigger>
                                    <TooltipContent className="max-w-xs">{stubTooltip}</TooltipContent>
                                </Tooltip>
                            ) : (
                                <StatusBadge tone={row.enabled ? "success" : "neutral"}>
                                    {row.enabled ? commonT("enabled") : commonT("disabled")}
                                </StatusBadge>
                            ),
                    },
                    {
                        id: "refunds",
                        header: cols.supportsRefunds,
                        cell: (row) => <BooleanMark value={row.supportsRefunds} />,
                    },
                    {
                        id: "ordering",
                        header: cols.ordering,
                        cell: (row) => formatNumber(row.ordering, locale),
                        className: "text-end",
                    },
                    {
                        id: "actions",
                        header: <span className="sr-only">{cols.actions}</span>,
                        cell: (row) => (
                            <div className="flex justify-end">
                                <IconButton asChild variant="ghost" size="sm" aria-label={commonT("edit")}>
                                    <Link href={`/payments/${row.code}` as never}>
                                        <Pencil aria-hidden="true" />
                                    </Link>
                                </IconButton>
                            </div>
                        ),
                        className: "w-16 text-end",
                        pinned: "end",
                        card: "actions",
                    },
                ]}
                stackOnMobile
                rows={data}
                getRowKey={(row) => row.id}
                emptyState="—"
            />
        </TooltipProvider>
    );
}
