"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { DataTable } from "#/components/DataTable";
import { EmptyState } from "#/components/empty-state";
import { Button, IconButton } from "#/components/ui/button";
import { BooleanMark, DataGridCellCode, DataGridCellEntity, DataGridCellStatus } from "#/components/ui/data-grid/cells";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { Skeleton } from "#/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "#/components/ui/tooltip";
import { Info, Pencil } from "#/icons";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { usePaymentGateways, useReorderPaymentGateways } from "#/lib/queries/payments";
import { useSortableOrder } from "#/lib/queries/use-sortable-order";
import { routes } from "#/lib/routes";
import type { AdminPaymentGateway } from "#/lib/types";

/** Stable empty list so the order hook's committed ids don't change identity while loading. */
const EMPTY: AdminPaymentGateway[] = [];

/**
 * Payment-gateways table — the store-config screen listing every PSP the platform recognises for the
 * tenant. Subscribes to the shared `usePaymentGateways` hook (same-origin proxy) and renders a
 * skeleton while loading and a retry-able error state on failure. `"stub"` rows surface a warning
 * badge + tooltip; live rows show enabled/disabled. Rows are in checkout order and reorder by drag
 * and drop (settle-then-persist: one write after the operator stops dragging).
 */
export function PaymentsView() {
    const router = useRouter();
    const locale = useLocale() as Locale;
    const t = useTranslations("Payments");
    const commonT = useTranslations("Common");
    const sortableT = useTranslations("Sortable");
    const { data, isPending, refetch } = usePaymentGateways();
    const reorderMutation = useReorderPaymentGateways();
    const order = useSortableOrder({
        items: data ?? EMPTY,
        getId: (row: AdminPaymentGateway) => row.id,
        persist: reorderMutation.mutateAsync,
    });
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
            <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card py-10 text-center">
                <p className="text-muted-foreground text-ui">{commonT("errorLoading")}</p>
                <Button variant="outline" size="sm" onClick={() => refetch()}>
                    {commonT("retry")}
                </Button>
            </div>
        );
    }

    return (
        <TooltipProvider>
            <p className="mb-3 text-muted-foreground text-meta">{sortableT("hint")}</p>
            <DataTable<AdminPaymentGateway>
                onRowOpen={(row) => router.push(routes.payments.gateway.generate({ code: row.code }) as never)}
                columns={[
                    {
                        id: "title",
                        header: cols.title,
                        card: "title",
                        lines: 2,
                        /** The gateway's logo tile, its name (500, the row link) over its description; «توسعه» as the one neutral label. */
                        cell: (row) => (
                            <DataGridCellEntity
                                media={<ProviderLogo code={row.code} size="md" className="size-7" name={row.title[locale]} />}
                                name={row.title[locale]}
                                href={routes.payments.gateway.generate({ code: row.code })}
                                label={row.devOnly ? t("devOnly.badge") : undefined}
                                secondary={row.description[locale]}
                            />
                        ),
                    },
                    {
                        id: "code",
                        header: cols.code,
                        cell: (row) => <DataGridCellCode value={row.code} />,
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
                                        <DataGridCellStatus tone="warning">{stubBadge}</DataGridCellStatus>
                                        <Info className="size-3 text-muted-foreground" aria-hidden="true" />
                                    </TooltipTrigger>
                                    <TooltipContent className="max-w-xs">{stubTooltip}</TooltipContent>
                                </Tooltip>
                            ) : (
                                <DataGridCellStatus tone={row.enabled ? "success" : "neutral"}>
                                    {row.enabled ? commonT("enabled") : commonT("disabled")}
                                </DataGridCellStatus>
                            ),
                    },
                    {
                        id: "refunds",
                        header: cols.supportsRefunds,
                        cell: (row) => <BooleanMark value={row.supportsRefunds} />,
                    },
                    {
                        id: "actions",
                        revealOnHover: true,
                        header: <span className="sr-only">{cols.actions}</span>,
                        cell: (row) => (
                            <div className="flex justify-end">
                                <IconButton
                                    variant="ghost"
                                    size="xs"
                                    aria-label={commonT("edit")}
                                    render={<Link href={routes.payments.gateway.generate({ code: row.code }) as never} />}
                                >
                                    <Pencil aria-hidden="true" />
                                </IconButton>
                            </div>
                        ),
                        className: "w-16 text-end",
                        pinned: "end",
                        card: "actions",
                    },
                ]}
                stackOnMobile
                rows={order.ordered}
                getRowKey={(row) => row.id}
                sortable={{
                    id: "payment-gateways",
                    getLabel: (row) => row.title[locale],
                    onReorder: (ids) => order.reorder(ids as number[]),
                    disabled: order.isSaving,
                }}
                emptyState={<EmptyState illustration="payments" title={t("empty")} />}
            />
        </TooltipProvider>
    );
}
