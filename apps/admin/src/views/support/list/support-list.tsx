"use client";

import { FillPage } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsInteger, parseAsString, parseAsStringEnum, useQueryState } from "nuqs";
import { useMemo } from "react";

import { CountTabs } from "#/components/CountTabs";
import { DataTable } from "#/components/DataTable";
import { type EmptyFilterChip, EmptyState, pickEmptyIntent } from "#/components/empty-state";
import { PageHeader } from "#/components/PageHeader";
import { Button } from "#/components/ui/button";
import { DataGridCellDate, DataGridCellEmpty, DataGridCellStatus, DataGridCellText } from "#/components/ui/data-grid/cells";
import { DataTableFacetedFilter } from "#/components/ui/data-grid/data-table-faceted-filter";
import { SearchField } from "#/components/ui/search-field";
import { MessageCirclePlus } from "#/icons";
import { formatNumber, formatOrderNumber } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import {
    SUPPORT_TABS,
    type SupportTab,
    type SupportTicketSummary,
    useSupportCounts,
    useSupportMeta,
    useSupportTickets,
} from "#/lib/queries/support";
import { useTeamMembers } from "#/lib/queries/team";
import { routes } from "#/lib/routes";
import { useCan } from "#/lib/shop/shop-context";
import { cn } from "#/lib/utils";

import { useOpenNewTicket } from "../new/use-open-new-ticket";
import { RefChip } from "../parts/linked-records";
import { AgentAvatar } from "../parts/people";
import { topicName } from "../parts/start-fields";
import { supportStatusTone } from "../status-tone";
import { topicIcon } from "../topic-icon";

const PER_PAGE = 25;

/**
 * «پشتیبانی»: the shop's tickets (`docs/support.md` §2 "Tickets list"). Count tabs (open, waiting on
 * you, solved, all), a search over number / subject / body, the topic and creator facets (creator
 * for owners and admins, who see every ticket), and a linked-record scope from a record page. Each
 * row says whose turn it is; an unread reply carries a dot. Phones get stacked cards.
 */
export function SupportList() {
    const router = useRouter();
    const t = useTranslations("Support.list");
    const common = useTranslations("Support.common");
    const locale = useLocale() as Locale;
    const canManageTeam = useCan("team.manage");
    const [tab, setTab] = useQueryState("tab", parseAsStringEnum<SupportTab>([...SUPPORT_TABS]).withDefault("open"));
    const [page, setPage] = useQueryState("page", parseAsInteger.withDefault(1));
    const [q, setQ] = useQueryState("q", parseAsString.withDefault(""));
    const [topic, setTopic] = useQueryState("topic", parseAsString);
    const [creator, setCreator] = useQueryState("creator", parseAsInteger);
    const [linked, setLinked] = useQueryState("linked", parseAsString);
    const counts = useSupportCounts();
    const meta = useSupportMeta();
    const viewAll = meta.data?.view_all ?? false;
    const members = useTeamMembers(viewAll && canManageTeam);
    const list = useSupportTickets({ tab, page, limit: PER_PAGE, q, category: topic, requester: creator, linked });
    const rows = list.data?.data ?? [];
    const pager = list.data?.meta;
    const openNew = useOpenNewTicket();
    const topics = meta.data?.topics ?? [];
    const topicLabel = (key: string) => {
        const found = topics.find((item) => item.key === key);
        return found ? topicName(found, locale) : key;
    };

    const resetPage = () => void setPage(1);
    const linkedRef = useMemo(() => {
        const match = /^([a-z]+):(\d+)$/.exec(linked ?? "");
        return match ? { kind: match[1] as SupportTicketSummary["linked_refs"][number]["kind"], id: Number(match[2]) } : null;
    }, [linked]);

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                primaryAction={
                    <Button variant="primary" size="sm" onClick={() => openNew({})}>
                        <MessageCirclePlus className="size-4" aria-hidden="true" />
                        {common("newTicket")}
                    </Button>
                }
            />
            <CountTabs
                tabs={SUPPORT_TABS.map((key) => ({ key, label: t(`tabs.${key}`), count: counts.data?.[key] }))}
                value={tab}
                onChange={(next) => {
                    void setTab(next);
                    resetPage();
                }}
                locale={locale}
                aria-label={t("title")}
            />
            <div className="flex flex-wrap items-center gap-2">
                <SearchField
                    value={q}
                    onValueChange={(next) => {
                        void setQ(next);
                        resetPage();
                    }}
                    placeholder={t("searchPlaceholder")}
                />
                <DataTableFacetedFilter
                    facet={{
                        paramKey: "topic",
                        label: t("facets.topic"),
                        multiple: false,
                        options: topics.map((item) => {
                            const Icon = topicIcon(item.icon);
                            return { value: item.key, label: topicName(item, locale), icon: <Icon className="size-3.5" /> };
                        }),
                    }}
                    selected={topic ? [topic] : []}
                    onChange={(values) => {
                        void setTopic(values[0] ?? null);
                        resetPage();
                    }}
                    clearLabel={t("facets.clear")}
                    selectedLabelFormat={(count) => formatNumber(count, locale)}
                />
                {viewAll && (members.data?.length ?? 0) > 1 ? (
                    <DataTableFacetedFilter
                        facet={{
                            paramKey: "creator",
                            label: t("facets.creator"),
                            multiple: false,
                            options: (members.data ?? []).map((member) => ({
                                value: String(member.account_id),
                                label: member.display_name ?? member.email ?? member.phone ?? `#${member.account_id}`,
                            })),
                        }}
                        selected={creator === null ? [] : [String(creator)]}
                        onChange={(values) => {
                            void setCreator(values[0] ? Number(values[0]) : null);
                            resetPage();
                        }}
                        clearLabel={t("facets.clear")}
                        selectedLabelFormat={(count) => formatNumber(count, locale)}
                    />
                ) : null}
                {linkedRef ? (
                    <span className="flex items-center gap-1.5 text-meta text-muted-foreground">
                        {t("facets.linked")}
                        <RefChip
                            value={{ ...linkedRef, label: null }}
                            onRemove={() => {
                                void setLinked(null);
                                resetPage();
                            }}
                        />
                    </span>
                ) : null}
            </div>
            <DataTable<SupportTicketSummary>
                stackOnMobile
                sort={{ column: "activity", direction: "desc" }}
                isRefetching={list.isPlaceholderData}
                page={pager ? { total: pager.total, limit: pager.limit } : undefined}
                getRowKey={(row) => row.id}
                onRowOpen={(row) => router.push(routes.support.detail.generate({ id: row.id }) as never)}
                rows={rows}
                isLoading={list.isPending}
                emptyState={
                    <SupportEmpty
                        tab={tab}
                        q={q}
                        topic={topic ? topicLabel(topic) : null}
                        onReset={() => {
                            void setTab("open");
                            void setQ("");
                            void setTopic(null);
                            void setCreator(null);
                            void setLinked(null);
                            resetPage();
                        }}
                        onClearSearch={() => {
                            void setQ("");
                            resetPage();
                        }}
                        onClearTopic={() => {
                            void setTopic(null);
                            resetPage();
                        }}
                        onNew={() => openNew({})}
                    />
                }
                columns={[
                    {
                        id: "subject",
                        header: t("columns.subject"),
                        card: "title",
                        lines: 2,
                        className: "min-w-64",
                        cell: (row) => (
                            <span className="flex min-w-0 items-center gap-2">
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "size-2 shrink-0 rounded-full",
                                        row.unread ? "bg-unread-dot" : "bg-transparent",
                                    )}
                                />
                                <span className="flex min-w-0 flex-col">
                                    <Link
                                        href={routes.support.detail.generate({ id: row.id }) as never}
                                        className={cn(
                                            "truncate underline-offset-4 hover:underline",
                                            row.unread ? "font-semibold text-foreground" : "font-medium text-foreground",
                                        )}
                                        title={row.subject}
                                    >
                                        {row.subject}
                                        {row.unread ? <span className="sr-only"> · {t("unread")}</span> : null}
                                    </Link>
                                    <span className="truncate text-meta text-muted-foreground tabular-nums">
                                        #{formatOrderNumber(row.number, locale)}
                                        {viewAll && row.requester?.name ? ` · ${row.requester.name}` : ""}
                                    </span>
                                </span>
                            </span>
                        ),
                    },
                    {
                        id: "status",
                        header: t("columns.status"),
                        cell: (row) => (
                            <DataGridCellStatus tone={supportStatusTone(row.status)}>
                                {common(`status.${row.status}`)}
                            </DataGridCellStatus>
                        ),
                    },
                    {
                        id: "topic",
                        header: t("columns.topic"),
                        cell: (row) => <DataGridCellText value={topicLabel(row.category_key)} />,
                    },
                    {
                        id: "assignee",
                        header: t("columns.assignee"),
                        cell: (row) =>
                            row.assignee?.first_name || row.assignee?.name ? (
                                <span
                                    className="flex min-w-0 items-center gap-2"
                                    title={common("agentFromTeam", { name: row.assignee.name ?? "" })}
                                >
                                    <AgentAvatar name={row.assignee.name} src={row.assignee.avatar_url} size="sm" />
                                    <span className="truncate">{row.assignee.name ?? row.assignee.first_name}</span>
                                </span>
                            ) : (
                                <DataGridCellEmpty />
                            ),
                    },
                    {
                        id: "activity",
                        header: t("columns.activity"),
                        cell: (row) => <DataGridCellDate value={row.last_message_at ?? row.created_at} locale={locale} />,
                    },
                ]}
            />
            {pager && pager.lastPage > 1 ? (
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
                        {formatNumber(page, locale)} / {formatNumber(pager.lastPage, locale)}
                    </span>
                    <Button
                        variant="outline"
                        size="sm"
                        // oxlint-disable-next-line raayti/disabled-says-why -- already on the last page
                        disabled={page >= pager.lastPage}
                        onClick={() => void setPage(page + 1)}
                    >
                        {t("next")}
                    </Button>
                </div>
            ) : null}
        </FillPage>
    );
}

/**
 * Empty states: no tickets ever is a first use with the illustration and «تیکت جدید»; nothing
 * waiting on the shop is good news; a search or facet that hides everything names itself.
 */
function SupportEmpty({
    tab,
    q,
    topic,
    onReset,
    onClearSearch,
    onClearTopic,
    onNew,
}: {
    tab: SupportTab;
    q: string;
    topic: string | null;
    onReset: () => void;
    onClearSearch: () => void;
    onClearTopic: () => void;
    onNew: () => void;
}) {
    const t = useTranslations("Support.list.empty");
    const tabs = useTranslations("Support.list.tabs");
    const shared = useTranslations("EmptyState");
    const searching = q.trim().length > 0;
    const filtered = searching || topic !== null;
    const intent = pickEmptyIntent({ filtered, allClear: tab === "awaiting_you" || tab === "open" });
    const chips: EmptyFilterChip[] = [];
    if (searching) chips.push({ key: "q", label: shared("searchChip", { q }), onRemove: onClearSearch });
    if (topic !== null) chips.push({ key: "topic", label: topic, onRemove: onClearTopic });

    if (intent === "no-results") {
        return (
            <EmptyState
                size="page"
                intent="no-results"
                title={t("filtered.title")}
                description={t("filtered.description", { tab: tabs(tab) })}
                filters={chips}
                action={{ label: t("filtered.reset"), onClick: onReset }}
            />
        );
    }
    if (tab === "awaiting_you") {
        return (
            <EmptyState
                size="page"
                intent="all-clear"
                illustration="support"
                title={t("waiting.title")}
                description={t("waiting.description")}
            />
        );
    }
    return (
        <EmptyState
            size="page"
            intent="first-use"
            illustration="support"
            title={t(tab === "all" ? "none.title" : `${tab}.title`)}
            description={t(tab === "all" ? "none.description" : `${tab}.description`)}
            action={{ label: t("none.action"), onClick: onNew }}
        />
    );
}
