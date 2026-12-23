"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsArrayOf, parseAsString, parseAsStringEnum } from "nuqs";
import { useCallback, useMemo, useState } from "react";

import { CountTabs } from "#/components/CountTabs";
import { entityHref, NotificationGlyph, notificationIcon } from "#/components/notification-panel";
import { PageHeader } from "#/components/PageHeader";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import {
    buildDataGridToolbarLabels,
    DataGridToolbar,
    DataTable,
    DataTableBulkBar,
    type Row,
    useColumnState,
    useSelectionState,
} from "#/components/ui/data-grid";
import type { FacetedFilterDef } from "#/components/ui/data-grid/types";
import { toast } from "#/components/ui/toast";
import { Check, CheckCheck, Mail, Trash2 } from "#/icons";
import { formatNumber, formatRelativeTime } from "#/lib/format";
import { useHydrated } from "#/lib/hooks/use-hydrated";
import { useRouter } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { downloadOrderExport } from "#/lib/order-exports/api";
import {
    type AdminNotification,
    NOTIFICATION_KIND_KEYS,
    NOTIFICATION_KINDS,
    NOTIFICATION_TABS,
    type NotificationBulkAction,
    type NotificationKind,
    type NotificationTab,
    useBulkNotifications,
    useMarkAllNotificationsRead,
    useMarkNotificationRead,
    useNotificationCounts,
    useNotifications,
    useNotificationStream,
    useNotificationTable,
} from "#/lib/queries/notifications";
import { routes } from "#/lib/routes";
import { useListSort, useTableView } from "#/lib/table-view";
import { cn } from "#/lib/utils";
import { orderPreviewSheet } from "#/views/orders/list/order-preview-sheet-definition";

import { buildNotificationColumns } from "./columns";

const TABLE_ID = "admin.notifications.list";
const DEFAULT_PINNING = { start: ["select"], end: ["actions"] };

/** Stable {@link useTableView} options (an inline literal would rebuild every setter each render). */
const TABLE_VIEW_OPTIONS = {
    initial: { limit: 25 },
    extras: {
        q: parseAsString.withDefault(""),
        tab: parseAsStringEnum<NotificationTab>([...NOTIFICATION_TABS]).withDefault("all"),
        kind: parseAsArrayOf(parseAsStringEnum<NotificationKind>(NOTIFICATION_KIND_KEYS)).withDefault([]),
    },
};

const getRowId = (row: AdminNotification) => String(row.id);

const BAR_BUTTON = "h-7 gap-1.5 px-2 text-background hover:bg-background/10 hover:text-background";
const BAR_DANGER = "h-7 gap-1.5 px-2 text-inverse-danger hover:bg-danger-solid hover:text-danger-foreground";

/**
 * Notifications: everything the bell holds, as a full list the member can manage — tabs for all /
 * unread / read, a kind filter, search over what a notification names, newest first. A row opens
 * what it is about (an order opens its preview in place, an export downloads) and marks itself
 * read; the menu and the bulk bar mark read / unread or delete. Live updates refetch the list.
 */
export function NotificationsList() {
    const t = useTranslations("NotificationsPage");
    const reasons = useTranslations("Common.reasons");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const orderSheet = orderPreviewSheet.useSheet();
    const tv = useTableView(TABLE_VIEW_OPTIONS);
    const ui = useColumnState({ id: TABLE_ID, defaultPinning: DEFAULT_PINNING });
    const selection = useSelectionState();
    const { sort, setSort } = useListSort(tv.query.sort, tv.setSort, "admin/notifications");

    const kinds = tv.kind as NotificationKind[];
    const list = useNotificationTable({ query: tv.query, tab: tv.tab, kinds, q: tv.q });
    const counts = useNotificationCounts({ kinds, q: tv.q });
    /** The bell's query carries the live channel; reading it here keeps the page live too. */
    const bell = useNotifications();
    useNotificationStream(bell.channel);

    const markRead = useMarkNotificationRead();
    const markAll = useMarkAllNotificationsRead();
    const bulk = useBulkNotifications();
    const [deleting, setDeleting] = useState<number[] | null>(null);

    const clearSelection = selection.clearSelection;
    const setTab = tv.setTab;
    const changeTab = useCallback(
        (next: NotificationTab) => {
            clearSelection();
            setTab(next);
        },
        [clearSelection, setTab],
    );

    const run = useCallback(
        async (action: NotificationBulkAction, ids: number[]) => {
            const result = await runWithToast(() => bulk.mutateAsync({ action, ids }), { error: t("feedback.failed") });
            if (result === undefined) return false;
            toast.add({
                title: t(`feedback.${action}`, { count: formatNumber(result.updated, locale) }),
                timeout: 2500,
                data: { tone: "success" },
            });
            return true;
        },
        [bulk, t, locale],
    );

    const open = useCallback(
        (item: AdminNotification) => {
            if (item.read_at === null) markRead.mutate({ id: item.id });
            if (item.entity_kind === "order" && item.entity_id !== null) {
                orderSheet.open({ id: Number(item.entity_id) });
                return;
            }
            if (item.entity_kind === "order_export" && item.entity_id !== null) {
                const id = item.entity_id;
                void downloadOrderExport(id, locale).then((ok) => {
                    if (!ok) router.push(routes.orders.list.generate() as never);
                });
                return;
            }
            const href = entityHref(item);
            if (href !== null) router.push(href as never);
        },
        [markRead, orderSheet, locale, router],
    );
    const canOpen = useCallback(
        (item: AdminNotification) =>
            entityHref(item) !== null || (item.entity_kind === "order_export" && item.entity_id !== null),
        [],
    );

    const columns = useMemo(
        () =>
            buildNotificationColumns({
                locale,
                sort,
                onSort: setSort,
                onHideColumn: (columnId) => ui.setColumnVisibility({ ...ui.columnVisibility, [columnId]: false }),
                sortLabels: { asc: t("sort.asc"), desc: t("sort.desc"), hide: t("sort.hide") },
                t: (key, values) => t(key, values),
                canOpen,
                onOpen: open,
                onToggleRead: (row) => void run(row.read_at === null ? "read" : "unread", [row.id]),
                onDelete: (row) => setDeleting([row.id]),
            }),
        [locale, sort, setSort, ui, t, canOpen, open, run],
    );

    const columnVisibilityItems = useMemo(
        () => [
            { id: "notification", label: t("table.notification"), canHide: false },
            { id: "kind", label: t("table.kind"), canHide: true },
            { id: "created", label: t("table.created"), canHide: true },
        ],
        [t],
    );

    const facets = useMemo<FacetedFilterDef<NotificationKind>[]>(
        () => [
            {
                paramKey: "kind",
                label: t("filters.kind"),
                multiple: true,
                options: NOTIFICATION_KIND_KEYS.map((kind) => ({
                    value: kind,
                    label: t(`kinds.${kind}`),
                    icon: <span className="[&>svg]:size-3.5">{notificationIcon(NOTIFICATION_KINDS[kind][0])}</span>,
                })),
            },
        ],
        [t],
    );

    const hasActiveFilters = tv.q.length > 0 || kinds.length > 0 || tv.tab !== "all";
    const clearFilters = useCallback(() => tv.resetFilters({ q: "", tab: "all", kind: [] }), [tv]);
    const meta = list.data?.meta ?? { page: tv.query.page, limit: tv.query.limit, total: 0, lastPage: 1 };
    const unread = counts.data?.unread ?? bell.unread;
    /** The shell may have the count before this page hydrates; a `disabled` that differs from the server's HTML would stick. */
    const hydrated = useHydrated();

    const renderCard = useCallback(
        (row: Row<AdminNotification>) => <NotificationCard item={row.original} locale={locale} />,
        [locale],
    );

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                actions={
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={markAll.isPending}
                        disabledReason={hydrated && unread === 0 ? reasons("noUnread") : undefined}
                        onClick={() =>
                            void runWithToast(() => markAll.mutateAsync(), {
                                success: t("feedback.allRead"),
                                error: t("feedback.failed"),
                            })
                        }
                        data-testid="notifications-mark-all"
                    >
                        <CheckCheck aria-hidden="true" />
                        {t("markAllRead")}
                    </Button>
                }
            />

            <CountTabs
                value={tv.tab}
                onChange={changeTab}
                locale={locale}
                aria-label={t("tabsLabel")}
                tabs={NOTIFICATION_TABS.map((key) => ({ key, label: t(`tabs.${key}`), count: counts.data?.[key] }))}
            />

            <DataTable<AdminNotification>
                caption={t("title")}
                data={list.data?.data ?? []}
                columns={columns}
                getRowId={getRowId}
                meta={meta}
                limitOptions={[10, 25, 50, 100]}
                onPageChange={tv.setPage}
                onLimitChange={tv.setLimit}
                sort={sort}
                onSortChange={setSort}
                selectedIds={selection.selectedIds}
                onSelectedIdsChange={selection.setSelected}
                columnVisibility={ui.columnVisibility}
                onColumnVisibilityChange={ui.setColumnVisibility}
                columnOrder={ui.columnOrder}
                onColumnOrderChange={ui.setColumnOrder}
                stickyColumns={ui.columnPinning}
                onColumnPinningChange={ui.setColumnPinning}
                columnSizing={ui.columnSizing}
                onColumnSizingChange={ui.setColumnSizing}
                density={ui.density}
                isLoading={list.isPending}
                isRefetching={list.isPlaceholderData}
                isError={list.isError}
                onRetry={() => void list.refetch()}
                onClearFilters={clearFilters}
                hasActiveFilters={hasActiveFilters}
                emptyIllustration="notifications"
                emptyAllClear={!hasActiveFilters}
                onRowOpen={open}
                renderCard={renderCard}
                bulkActions={(selected) => {
                    const ids = Array.from(selected.selectedIds, Number).filter((id) => Number.isSafeInteger(id) && id > 0);
                    return (
                        <DataTableBulkBar
                            selectedCount={selected.selectedIds.size}
                            onClear={selected.clearSelection}
                            clearLabel={t("bulk.clear")}
                            label={(count) => t("bulk.selectedCount", { count: formatNumber(count, locale) })}
                        >
                            {tv.tab !== "read" ? (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className={BAR_BUTTON}
                                    disabled={bulk.isPending}
                                    onClick={() => void run("read", ids)}
                                    data-testid="notifications-bulk-read"
                                >
                                    <Check className="size-3.5" aria-hidden="true" />
                                    {t("actions.markRead")}
                                </Button>
                            ) : null}
                            {tv.tab !== "unread" ? (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className={BAR_BUTTON}
                                    disabled={bulk.isPending}
                                    onClick={() => void run("unread", ids)}
                                    data-testid="notifications-bulk-unread"
                                >
                                    <Mail className="size-3.5" aria-hidden="true" />
                                    {t("actions.markUnread")}
                                </Button>
                            ) : null}
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className={BAR_DANGER}
                                disabled={bulk.isPending}
                                onClick={() => setDeleting(ids)}
                                data-testid="notifications-bulk-delete"
                            >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                                {t("actions.delete")}
                            </Button>
                        </DataTableBulkBar>
                    );
                }}
                toolbar={
                    <DataGridToolbar
                        q={tv.q}
                        onQChange={tv.setQ}
                        facets={facets}
                        facetValues={{ kind: kinds }}
                        onFacetValuesChange={(_key, values) => {
                            clearSelection();
                            tv.setKind(values as NotificationKind[]);
                        }}
                        columns={columnVisibilityItems}
                        columnVisibility={ui.columnVisibility}
                        onColumnVisibilityChange={ui.setColumnVisibility}
                        columnOrder={ui.columnOrder}
                        onColumnOrderChange={ui.setColumnOrder}
                        pinnedIds={ui.pinnedIds}
                        onReset={ui.reset}
                        density={ui.density}
                        onDensityChange={ui.setDensity}
                        onRefresh={() => {
                            void list.refetch();
                            void counts.refetch();
                        }}
                        labels={buildDataGridToolbarLabels(t, t("search"))}
                    />
                }
                labels={{
                    empty:
                        tv.tab === "unread"
                            ? { title: t("empty.unreadTitle"), description: t("empty.unreadBody") }
                            : { title: t("empty.title"), description: t("empty.body") },
                    filtered: { title: t("empty.filteredTitle"), description: t("empty.filteredBody") },
                    clearFiltersLabel: t("toolbar.clearAll"),
                    errorTitle: t("errorTitle"),
                    errorRetry: t("errorRetry"),
                    pagination: {
                        rowsPerPage: t("pagination.rowsPerPage"),
                        showing: (from, to, total) =>
                            t("pagination.showing", {
                                from: formatNumber(from, locale),
                                to: formatNumber(to, locale),
                                total: formatNumber(total, locale),
                            }),
                        selectedOf: (selected, total) =>
                            t("pagination.selectedOf", {
                                selected: formatNumber(selected, locale),
                                total: formatNumber(total, locale),
                            }),
                        first: t("pagination.first"),
                        previous: t("pagination.previous"),
                        next: t("pagination.next"),
                        last: t("pagination.last"),
                        pageOf: (page, lastPage) =>
                            t("pagination.pageOf", {
                                page: formatNumber(page, locale),
                                lastPage: formatNumber(lastPage, locale),
                            }),
                    },
                }}
                formatNumber={(value: number) => formatNumber(value, locale)}
            />

            <OverlayTarget target={deleting}>
                {(ids, { open: isOpen }) => (
                    <ConfirmDialog
                        open={isOpen}
                        onOpenChange={(next) => !next && setDeleting(null)}
                        title={t("delete.title", { count: ids.length })}
                        description={t("delete.body")}
                        confirmLabel={t("delete.confirm")}
                        cancelLabel={t("delete.cancel")}
                        tone="danger"
                        isConfirming={bulk.isPending}
                        onConfirm={async () => {
                            if (await run("delete", ids)) {
                                const remaining = new Set(selection.selectedIds);
                                for (const id of ids) remaining.delete(String(id));
                                selection.setSelected(remaining);
                                setDeleting(null);
                            }
                        }}
                    />
                )}
            </OverlayTarget>
        </FillPage>
    );
}

/** The phone card: glyph, title, detail and when, with the unread weight. */
function NotificationCard({ item, locale }: { item: AdminNotification; locale: Locale }) {
    const unread = item.read_at === null;
    return (
        <div className="flex items-start gap-3">
            <NotificationGlyph type={item.type} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={cn("truncate", unread ? "font-semibold" : "font-medium")}>{item.title}</span>
                {item.body !== null ? <span className="line-clamp-2 text-muted-foreground text-meta">{item.body}</span> : null}
                {item.created_at !== null ? (
                    <time className="text-muted-foreground text-meta tabular-nums" dateTime={item.created_at}>
                        {formatRelativeTime(item.created_at, locale)}
                    </time>
                ) : null}
            </div>
            {unread ? <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-unread-dot" /> : null}
        </div>
    );
}
