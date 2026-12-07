"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsStringEnum, useQueryState } from "nuqs";

import { DataTable } from "#/components/DataTable";
import { PageHeader } from "#/components/PageHeader";
import { StatusBadge } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { type AiApprovalsTab, type AiApprovalSummary, useAiApprovals } from "#/lib/queries/ai";
import { routes } from "#/lib/routes";
import { AiSectionTabs } from "#/views/ai/ai-section-tabs";

import { planStatusTone } from "./plan-model";
import { PlanDelta } from "./plan-parts";

const TABS = ["waiting", "all"] as const;

const tabParser = parseAsStringEnum<AiApprovalsTab>([...TABS]).withDefault("waiting");

/**
 * Approvals (`docs/mcp.md` §4.6, §7.3): the plans an AI app asked a person to approve. A member
 * sees their own; `ai.manage` sees everyone's. Each row opens the plan's page, where the diff, the
 * budgets and the approve / deny decision live.
 */
export function AiApprovalsView() {
    const t = useTranslations("ai.approvals");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const [tab, setTab] = useQueryState("tab", tabParser);
    const list = useAiApprovals({ tab });
    const open = (row: AiApprovalSummary) => router.push(routes.ai.approval.generate({ id: row.id }));

    return (
        <div className="flex flex-col gap-6">
            <PageHeader title={t("title")} subtitle={t("subtitle")} />
            <AiSectionTabs />
            <div className="flex flex-col gap-4">
                <SegmentedControl<AiApprovalsTab>
                    size="sm"
                    value={tab}
                    onValueChange={(next) => void setTab(next)}
                    aria-label={t("tabs.label")}
                    className="self-start"
                >
                    {TABS.map((key) => (
                        <SegmentedControlItem key={key} value={key}>
                            {t(`tabs.${key}`)}
                        </SegmentedControlItem>
                    ))}
                </SegmentedControl>
                {list.isError && list.items.length === 0 ? (
                    <EmptyState
                        title={t("loadFailed")}
                        action={
                            <Button size="sm" onClick={() => void list.refetch()}>
                                {t("retry")}
                            </Button>
                        }
                    />
                ) : (
                    <DataTable<AiApprovalSummary>
                        rows={list.items}
                        getRowKey={(row) => row.id}
                        isLoading={list.isPending}
                        isRefetching={list.isPlaceholderData}
                        stackOnMobile
                        onRowOpen={open}
                        sort={{ column: "requested", direction: "desc" }}
                        emptyState={
                            <EmptyState
                                size="page"
                                illustration="activity"
                                intent={tab === "waiting" ? "all-clear" : "first-use"}
                                title={t(`empty.${tab}.title`)}
                                description={t(`empty.${tab}.description`)}
                            />
                        }
                        columns={[
                            {
                                id: "plan",
                                header: t("columns.plan"),
                                card: "title",
                                lines: 2,
                                cell: (row) => (
                                    <span className="flex min-w-0 flex-col">
                                        <span className="truncate font-medium">{t(`kinds.${row.kind}`)}</span>
                                        <span className="truncate text-muted-foreground text-meta">
                                            <bdi>{row.client_name ?? t("unknownApp")}</bdi>
                                        </span>
                                    </span>
                                ),
                            },
                            {
                                id: "requester",
                                header: t("columns.requester"),
                                cell: (row) => <span className="truncate">{row.requester.name ?? `#${row.requester.id}`}</span>,
                            },
                            {
                                id: "count",
                                header: t("columns.count"),
                                className: "text-end",
                                lines: 2,
                                cell: (row) => (
                                    <span className="flex min-w-0 flex-col items-end">
                                        <span className="tabular-nums">{formatNumber(row.rendered.count, locale)}</span>
                                        {row.rendered.rial_delta !== 0 && (
                                            <span className="text-meta">
                                                <PlanDelta rial={row.rendered.rial_delta} />
                                            </span>
                                        )}
                                    </span>
                                ),
                            },
                            {
                                id: "status",
                                header: t("columns.status"),
                                cell: (row) => (
                                    <StatusBadge tone={planStatusTone(row.status)}>{t(`status.${row.status}`)}</StatusBadge>
                                ),
                            },
                            {
                                id: "requested",
                                header: t("columns.requested"),
                                lines: 2,
                                cell: (row) => (
                                    <span className="flex min-w-0 flex-col">
                                        <time dateTime={row.created_at} title={formatDateTime(row.created_at, locale)}>
                                            {formatRelativeTime(row.created_at, locale)}
                                        </time>
                                        {row.status === "awaiting_approval" && (
                                            <span className="truncate text-muted-foreground text-meta">
                                                {t("expiresAt", { time: formatDateTime(row.expires_at, locale) })}
                                            </span>
                                        )}
                                    </span>
                                ),
                            },
                            {
                                id: "actions",
                                header: <span className="sr-only">{t("columns.actions")}</span>,
                                card: "actions",
                                pinned: "end",
                                className: "w-28 text-end",
                                cell: (row) => (
                                    <Button variant="ghost" size="sm" onClick={() => open(row)}>
                                        {row.can_approve ? t("review") : t("open")}
                                    </Button>
                                ),
                            },
                        ]}
                    />
                )}
                {list.hasNextPage && (
                    <Button
                        size="sm"
                        className="self-center"
                        isLoading={list.isFetchingNextPage}
                        disabled={list.isFetchingNextPage}
                        onClick={() => void list.fetchNextPage()}
                    >
                        {t("loadMore")}
                    </Button>
                )}
            </div>
        </div>
    );
}
