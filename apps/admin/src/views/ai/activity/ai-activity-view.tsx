"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsStringEnum, useQueryState } from "nuqs";
import { useState } from "react";

import { DataTable } from "#/components/DataTable";
import { PageHeader } from "#/components/PageHeader";
import { StatusBadge } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Switch } from "#/components/ui/switch";
import { Users } from "#/icons";
import { formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import {
    type AiActivityEntry,
    type AiConnectionEvent,
    type AiConnectionScope,
    useAiActivity,
    useAiConnectionEvents,
} from "#/lib/queries/ai";
import { routes } from "#/lib/routes";
import { useCan } from "#/lib/shop/shop-context";
import { AiSectionTabs } from "#/views/ai/ai-section-tabs";

import { PLAN_ID_RE } from "../approvals/plan-model";

import { changeSummary, knownEventAction, outcomeTone, requestOutcome, revokeReasonOf } from "./activity-model";

const VIEWS = ["requests", "connections"] as const;
type ActivityView = (typeof VIEWS)[number];

const viewParser = parseAsStringEnum<ActivityView>([...VIEWS]).withDefault("requests");

/**
 * The AI activity page (`docs/mcp.md` §4.5): every request the member's AI connections made (every
 * member's with `ai.manage`), with its outcome, what it changed and how many customer rows it read,
 * and a second view of connections made and ended. Read-only: nothing here acts on a connection.
 */
export function AiActivityView() {
    const t = useTranslations("ai.activity");
    const canManage = useCan("ai.manage");
    const [view, setView] = useQueryState("view", viewParser);
    const [scope, setScope] = useState<AiConnectionScope>("mine");
    const [pii, setPii] = useState(false);
    const [failed, setFailed] = useState(false);
    const listScope: AiConnectionScope = canManage ? scope : "mine";

    return (
        <div className="flex flex-col gap-6">
            <PageHeader title={t("title")} subtitle={t("subtitle")} />
            <AiSectionTabs />
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <SegmentedControl<ActivityView>
                        size="sm"
                        value={view}
                        onValueChange={(next) => void setView(next)}
                        aria-label={t("views.label")}
                    >
                        {VIEWS.map((key) => (
                            <SegmentedControlItem key={key} value={key}>
                                {t(`views.${key}`)}
                            </SegmentedControlItem>
                        ))}
                    </SegmentedControl>
                    <div className="flex flex-wrap items-center gap-4">
                        {view === "requests" && (
                            <>
                                <FilterSwitch id="ai-activity-pii" checked={pii} onChange={setPii} label={t("filters.pii")} />
                                <FilterSwitch
                                    id="ai-activity-failed"
                                    checked={failed}
                                    onChange={setFailed}
                                    label={t("filters.failed")}
                                />
                            </>
                        )}
                        {canManage && (
                            <SegmentedControl<AiConnectionScope>
                                size="sm"
                                value={scope}
                                onValueChange={setScope}
                                aria-label={t("scope.label")}
                            >
                                <SegmentedControlItem value="mine">{t("scope.mine")}</SegmentedControlItem>
                                <SegmentedControlItem value="all">{t("scope.all")}</SegmentedControlItem>
                            </SegmentedControl>
                        )}
                    </div>
                </div>
                {view === "requests" ? (
                    <RequestsTable scope={listScope} pii={pii} failed={failed} />
                ) : (
                    <ConnectionEventsTable scope={listScope} />
                )}
            </div>
        </div>
    );
}

function FilterSwitch({
    id,
    checked,
    onChange,
    label,
}: {
    id: string;
    checked: boolean;
    onChange: (next: boolean) => void;
    label: string;
}) {
    return (
        <label htmlFor={id} className="flex items-center gap-2 text-muted-foreground text-ui">
            <Switch id={id} checked={checked} onCheckedChange={onChange} />
            {label}
        </label>
    );
}

function When({ iso, locale }: { iso: string; locale: Locale }) {
    return (
        <time dateTime={iso} title={formatDateTime(iso, locale)} className="truncate">
            {formatRelativeTime(iso, locale)}
        </time>
    );
}

function LoadMore({
    list,
    label,
}: {
    list: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown };
    label: string;
}) {
    if (!list.hasNextPage) return null;
    return (
        <Button
            size="sm"
            className="self-center"
            isLoading={list.isFetchingNextPage}
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
        >
            {label}
        </Button>
    );
}

function RequestsTable({ scope, pii, failed }: { scope: AiConnectionScope; pii: boolean; failed: boolean }) {
    const t = useTranslations("ai.activity");
    const locale = useLocale() as Locale;
    const list = useAiActivity({ scope, pii, failed });
    const filtered = pii || failed;

    if (list.isError && list.items.length === 0) {
        return (
            <EmptyState
                title={t("loadFailed")}
                action={
                    <Button size="sm" onClick={() => void list.refetch()}>
                        {t("retry")}
                    </Button>
                }
            />
        );
    }

    return (
        <div className="flex flex-col gap-3">
            <DataTable<AiActivityEntry>
                rows={list.items}
                getRowKey={(row) => row.id}
                isLoading={list.isPending}
                isRefetching={list.isPlaceholderData}
                stackOnMobile
                sort={{ column: "when", direction: "desc" }}
                emptyState={
                    <EmptyState
                        size="page"
                        illustration="activity"
                        intent={filtered ? "no-results" : "first-use"}
                        title={t(filtered ? "requests.empty.filtered" : "requests.empty.title")}
                        description={t(filtered ? "requests.empty.filteredHint" : "requests.empty.description")}
                    />
                }
                columns={[
                    {
                        id: "when",
                        header: t("columns.when"),
                        cell: (row) => <When iso={row.occurred_at} locale={locale} />,
                    },
                    {
                        id: "connection",
                        header: t("columns.connection"),
                        card: "title",
                        lines: 2,
                        cell: (row) => (
                            <span className="flex min-w-0 flex-col">
                                <span className="truncate font-medium" title={row.connection.name ?? undefined}>
                                    <bdi>{row.connection.name ?? t("unknownConnection")}</bdi>
                                </span>
                                <span className="truncate text-muted-foreground text-meta">
                                    {row.member.name ?? `#${row.member.id}`}
                                </span>
                            </span>
                        ),
                    },
                    {
                        id: "tool",
                        header: t("columns.tool"),
                        cell: (row) => (
                            <span className="truncate" title={row.route_name ?? undefined}>
                                <bdi dir="ltr" className="font-mono text-meta">
                                    {row.tool ?? row.method}
                                </bdi>
                            </span>
                        ),
                    },
                    {
                        id: "outcome",
                        header: t("columns.outcome"),
                        cell: (row) => {
                            const outcome = requestOutcome(row.status);
                            return (
                                <StatusBadge tone={outcomeTone(outcome)} title={row.error_code ?? String(row.status)}>
                                    {t(`outcome.${outcome}`)}
                                </StatusBadge>
                            );
                        },
                    },
                    {
                        id: "changes",
                        header: t("columns.changes"),
                        cell: (row) => <Changes row={row} locale={locale} />,
                    },
                    {
                        id: "customers",
                        header: t("columns.customers"),
                        className: "text-end",
                        cell: (row) =>
                            row.pii_rows > 0 ? (
                                <span className="inline-flex items-center gap-1 tabular-nums" title={t("customersHint")}>
                                    <Users className="size-3.5 text-muted-foreground" aria-hidden="true" />
                                    {formatNumber(row.pii_rows, locale)}
                                </span>
                            ) : null,
                    },
                ]}
            />
            <LoadMore list={list} label={t("loadMore")} />
        </div>
    );
}

/** What a request wrote: a count with every action on hover, or the plan it applied. */
function Changes({ row, locale }: { row: AiActivityEntry; locale: Locale }) {
    const t = useTranslations("ai.activity");
    const summary = changeSummary(row);
    const plan = row.plan_id !== null && PLAN_ID_RE.test(row.plan_id) ? row.plan_id : null;
    return (
        <span className="flex min-w-0 items-center gap-2">
            {summary.length > 0 && (
                <span
                    className="truncate"
                    title={summary.map((entry) => `${entry.action} × ${formatNumber(entry.count, locale)}`).join("\n")}
                >
                    {t("changesCount", { count: row.changes.length })}
                </span>
            )}
            {plan !== null && (
                <Link href={routes.ai.approval.generate({ id: plan })} className="shrink-0 text-link text-meta hover:underline">
                    {t("plan")}
                </Link>
            )}
        </span>
    );
}

function ConnectionEventsTable({ scope }: { scope: AiConnectionScope }) {
    const t = useTranslations("ai.activity");
    const locale = useLocale() as Locale;
    const list = useAiConnectionEvents({ scope });

    if (list.isError && list.items.length === 0) {
        return (
            <EmptyState
                title={t("loadFailed")}
                action={
                    <Button size="sm" onClick={() => void list.refetch()}>
                        {t("retry")}
                    </Button>
                }
            />
        );
    }

    return (
        <div className="flex flex-col gap-3">
            <DataTable<AiConnectionEvent>
                rows={list.items}
                getRowKey={(row) => row.id}
                isLoading={list.isPending}
                isRefetching={list.isPlaceholderData}
                stackOnMobile
                sort={{ column: "when", direction: "desc" }}
                emptyState={
                    <EmptyState
                        size="page"
                        illustration="activity"
                        title={t("connections.empty.title")}
                        description={t("connections.empty.description")}
                    />
                }
                columns={[
                    {
                        id: "when",
                        header: t("columns.when"),
                        cell: (row) => <When iso={row.occurred_at} locale={locale} />,
                    },
                    {
                        id: "event",
                        header: t("columns.event"),
                        card: "title",
                        cell: (row) => {
                            const action = knownEventAction(row.action);
                            return (
                                <span className="truncate font-medium">
                                    {action === null ? <bdi dir="ltr">{row.action}</bdi> : t(`events.${action}`)}
                                </span>
                            );
                        },
                    },
                    {
                        id: "connection",
                        header: t("columns.connection"),
                        cell: (row) => (
                            <span className="truncate" title={row.connection.name ?? undefined}>
                                <bdi>{row.connection.name ?? "—"}</bdi>
                            </span>
                        ),
                    },
                    {
                        id: "actor",
                        header: t("columns.actor"),
                        cell: (row) => (
                            <span className="truncate">
                                {row.actor === null ? t("system") : (row.actor.name ?? `#${row.actor.id}`)}
                            </span>
                        ),
                    },
                    {
                        id: "reason",
                        header: t("columns.reason"),
                        cell: (row) => {
                            const reason = revokeReasonOf(row);
                            return reason === null ? null : (
                                <span className="truncate text-muted-foreground">{t(`reasons.${reason}`)}</span>
                            );
                        },
                    },
                ]}
            />
            <LoadMore list={list} label={t("loadMore")} />
        </div>
    );
}
