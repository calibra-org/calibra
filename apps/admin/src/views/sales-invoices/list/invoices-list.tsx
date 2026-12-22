"use client";

import { FillPage } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsString, parseAsStringEnum } from "nuqs";
import { useCallback, useEffect, useMemo, useState } from "react";

import { CountTabs } from "#/components/CountTabs";
import { ListScopeBar, ScopeMedia } from "#/components/list-scope/list-scope-bar";
import { useCustomerScopeRecord } from "#/components/list-scope/scope-records";
import { PageHeader } from "#/components/PageHeader";
import { Button } from "#/components/ui/button";
import {
    buildFilterChips,
    DataTable,
    DataTableToolbar,
    DataTableViewOptions,
    type DateFacetDef,
    type FacetedFilterDef,
    type Row,
    useColumnState,
    useFilterPanelLabels,
} from "#/components/ui/data-grid";
import { CreditCard, FileText, Plus, Settings, User } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import {
    SALES_INVOICE_TABS,
    type SalesInvoiceSummary,
    type SalesInvoiceTab,
    useSalesInvoiceCounts,
    useSalesInvoicesList,
} from "#/lib/queries/sales-invoices";
import { useTeamMembers } from "#/lib/queries/team";
import { routes } from "#/lib/routes";
import { useCan } from "#/lib/shop/shop-context";
import {
    dateFilterValueToTableViewFilter,
    type FacetColumnMap,
    scopeIdFrom,
    serializeDateFacetForUrl,
    useDateFacetValues,
    useFacetValuesFromQuery,
    useListSort,
    useSetFacetValue,
    useTableView,
    withoutScope,
} from "#/lib/table-view";

import { buyerName, invoiceTitle } from "../shared/invoice-display";
import { InvoiceSeenMark, InvoiceStatusBadges } from "../shared/invoice-status";

import { AMOUNT_RANGE_KEYS, AMOUNT_RANGES, type AmountRange, amountRangeFrom, withAmountRange } from "./amount-facet";
import { AiBadge, buildInvoiceColumns, BuyerPhone, deadlineOf } from "./columns";

const TABLE_ID = "admin.sales-invoices.list";
const DEFAULT_PINNING = { start: ["number"], end: [] };

/** Hoisted so `useTableView`'s memoised setters keep their identity. */
const TABLE_VIEW_OPTIONS = {
    initial: { limit: 25 },
    extras: {
        q: parseAsString.withDefault(""),
        tab: parseAsStringEnum<SalesInvoiceTab>([...SALES_INVOICE_TABS]).withDefault("all"),
        created: parseAsString.withDefault(""),
    },
};

const FACET_COLUMN_MAP: FacetColumnMap = {
    kind: { field: "kind", op: "in" },
    creator: { field: "created_by_user_id", op: "in" },
    via: { field: "created_via", op: "in" },
};
const DATE_COLUMN_MAP = { created: { field: "created_at", calendar: "auto" as const } };

/** The remaining times move on while the page stays open. */
const CLOCK_MS = 60_000;

const getRowId = (row: SalesInvoiceSummary) => String(row.id);

/** Nothing here is bulk: each document is sent, renewed or cancelled on its own page. */
const NO_SELECTION: ReadonlySet<string> = new Set();
const ignoreSelection = () => undefined;

/** `/invoices`: every sales invoice of the shop (`docs/invoices.md` §6.2). */
export function InvoicesList() {
    const locale = useLocale() as Locale;
    const t = useTranslations("SalesInvoices");
    const router = useRouter();
    const tv = useTableView(TABLE_VIEW_OPTIONS);
    const ui = useColumnState({ id: TABLE_ID, defaultPinning: DEFAULT_PINNING });
    const { columnVisibility, setColumnVisibility } = ui;
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
        return () => clearInterval(timer);
    }, []);

    /** Team members are readable by admins; staff keep every other filter. */
    const canSeeTeam = useCan("team.manage");
    const { data: members } = useTeamMembers(canSeeTeam);

    const facets = useMemo<FacetedFilterDef[]>(() => {
        const money = (value: number | null) => (value === null ? "" : formatMoney(value, locale));
        return [
            {
                paramKey: "kind",
                label: t("list.filters.kind"),
                multiple: true,
                icon: <FileText className="size-3.5" aria-hidden="true" />,
                options: (["proforma", "invoice"] as const).map((value) => ({ value, label: t(`kind.${value}`) })),
            },
            ...(members === undefined
                ? []
                : [
                      {
                          paramKey: "creator",
                          label: t("list.filters.creator"),
                          multiple: true,
                          icon: <User className="size-3.5" aria-hidden="true" />,
                          options: members.map((member) => ({
                              value: String(member.id),
                              label: member.display_name ?? `#${member.id}`,
                          })),
                      },
                  ]),
            {
                paramKey: "amount",
                label: t("list.filters.amount"),
                multiple: false,
                icon: <CreditCard className="size-3.5" aria-hidden="true" />,
                options: AMOUNT_RANGE_KEYS.map((value) => ({
                    value,
                    label: t(`list.amount.${value}`, {
                        from: money(AMOUNT_RANGES[value][0]),
                        to: money(AMOUNT_RANGES[value][1]),
                    }),
                })),
            },
            {
                paramKey: "via",
                label: t("list.filters.via"),
                multiple: false,
                options: [
                    { value: "admin", label: t("list.via.admin") },
                    { value: "mcp", label: t("list.via.mcp") },
                ],
            },
        ];
    }, [t, locale, members]);

    const columnFacets = useFacetValuesFromQuery(tv.query, FACET_COLUMN_MAP);
    const setColumnFacet = useSetFacetValue(tv.query, tv.setFilter, FACET_COLUMN_MAP);
    const amount = amountRangeFrom(tv.query.filter);
    const facetValues = useMemo(() => ({ ...columnFacets, amount: amount === null ? [] : [amount] }), [columnFacets, amount]);
    const setFacetValues = useCallback(
        (key: string, values: string[]) => {
            if (key !== "amount") return setColumnFacet(key, values);
            tv.setFilter(withAmountRange(tv.query.filter, (values.at(-1) as AmountRange | undefined) ?? null));
        },
        [setColumnFacet, tv],
    );

    const dateFacets = useMemo<DateFacetDef[]>(
        () => [{ paramKey: "created", label: t("list.filters.date"), calendar: "auto" }],
        [t],
    );
    const dateFacetValues = useDateFacetValues(
        useMemo(() => ({ created: tv.created }), [tv.created]),
        DATE_COLUMN_MAP,
    );
    const setDateFacet = useCallback(
        (_key: string, value: typeof dateFacetValues.created) => {
            const others = tv.query.filter.filter((entry) => entry.field !== "created_at");
            const mapped = value === null ? null : dateFilterValueToTableViewFilter("created_at", value);
            tv.patch({
                query: { filter: mapped === null ? others : [...others, mapped] },
                extras: { created: serializeDateFacetForUrl(value) ?? "" },
            });
        },
        [tv],
    );

    const { sort, setSort } = useListSort(tv.query.sort, tv.setSort, "admin/sales_invoices");
    const q = tv.q.length > 0 ? tv.q : undefined;
    const list = useSalesInvoicesList({ query: tv.query, q, tab: tv.tab });
    const { data: counts } = useSalesInvoiceCounts(tv.query.filter, q);

    const customerId = scopeIdFrom(tv.query.filter, "customer_id");
    const customer = useCustomerScopeRecord(customerId);
    const clearScope = () => tv.setFilter(withoutScope(tv.query.filter, "customer_id"));

    const columns = useMemo(
        () =>
            buildInvoiceColumns({
                locale,
                t: t as never,
                sort,
                onSort: setSort,
                onHideColumn: (id) => setColumnVisibility({ ...columnVisibility, [id]: false }),
                sortLabels: { asc: t("list.sort.asc"), desc: t("list.sort.desc"), hide: t("list.sort.hide") },
                now,
            }),
        [locale, t, sort, setSort, columnVisibility, setColumnVisibility, now],
    );
    const columnItems = useMemo(
        () =>
            (["number", "customer", "amount", "status", "deadline", "creator", "date"] as const).map((key) => ({
                id: key === "date" ? "createdAt" : key,
                label: t(`list.columns.${key}`),
                canHide: key !== "number",
            })),
        [t],
    );

    const filterPanel = useFilterPanelLabels();
    const chips = useMemo(
        () => buildFilterChips({ q: tv.q, onQChange: tv.setQ, facets, facetValues, onFacetValuesChange: setFacetValues }),
        [tv.q, tv.setQ, facets, facetValues, setFacetValues],
    );
    const hasActiveFilters =
        tv.q !== "" || tv.tab !== "all" || tv.created !== "" || Object.values(facetValues).some((values) => values.length > 0);
    /** A customer scope is not a filter: clearing the filters keeps it (the scope bar owns leaving it). */
    const clearAll = useCallback(
        () =>
            tv.patch({
                query: { filter: tv.query.filter.filter((entry) => entry.field === "customer_id") },
                extras: { q: "", tab: "all", created: "" },
            }),
        [tv],
    );

    const newHref = routes.salesInvoices.create.generate(undefined, customerId === null ? undefined : { customer: customerId });
    const customerHref = customerId === null ? undefined : routes.customers.detail.generate({ id: customerId });
    const renderCard = useCallback((row: Row<SalesInvoiceSummary>) => <InvoiceCard row={row.original} now={now} />, [now]);

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={t("list.title")}
                back={customerHref === undefined ? undefined : { href: customerHref, label: t("list.scope.back") }}
                actions={
                    <Button variant="outline" size="sm" render={<Link href={routes.settings.salesInvoices.generate()} />}>
                        <Settings aria-hidden="true" />
                        {t("list.settings")}
                    </Button>
                }
                primaryAction={
                    <Button variant="primary" size="sm" render={<Link href={newHref as never} />}>
                        <Plus aria-hidden="true" />
                        {t("list.new")}
                    </Button>
                }
            />
            {customerId === null ? null : (
                <ListScopeBar
                    label={t("list.scope.label")}
                    name={customer?.name}
                    href={customerHref}
                    hrefLabel={customer === undefined ? undefined : t("list.scope.open", { name: customer.name })}
                    media={<ScopeMedia icon={<User />} />}
                    summary={
                        counts === undefined ? undefined : t("list.scope.count", { count: formatNumber(counts.all, locale) })
                    }
                    clearLabel={t("list.scope.showAll")}
                    onClear={clearScope}
                />
            )}
            <CountTabs
                value={tv.tab}
                onChange={tv.setTab}
                locale={locale}
                aria-label={t("list.tabsLabel")}
                tabs={SALES_INVOICE_TABS.map((key) => ({ key, label: t(`list.tabs.${key}`), count: counts?.[key] }))}
            />
            <DataTable<SalesInvoiceSummary>
                caption={t("list.title")}
                data={list.data?.data ?? []}
                columns={columns}
                getRowId={getRowId}
                meta={list.data?.meta ?? { page: tv.query.page, limit: tv.query.limit, total: 0, lastPage: 1 }}
                limitOptions={[10, 25, 50, 100]}
                onPageChange={tv.setPage}
                onLimitChange={tv.setLimit}
                sort={sort}
                onSortChange={setSort}
                columnVisibility={ui.columnVisibility}
                onColumnVisibilityChange={ui.setColumnVisibility}
                columnOrder={ui.columnOrder}
                onColumnOrderChange={ui.setColumnOrder}
                stickyColumns={ui.columnPinning}
                onColumnPinningChange={ui.setColumnPinning}
                columnSizing={ui.columnSizing}
                onColumnSizingChange={ui.setColumnSizing}
                selectedIds={NO_SELECTION}
                onSelectedIdsChange={ignoreSelection}
                density={ui.density}
                isLoading={list.isPending}
                isRefetching={list.isPlaceholderData}
                isError={list.isError}
                onRetry={() => void list.refetch()}
                hasActiveFilters={hasActiveFilters}
                onClearFilters={clearAll}
                activeFilterChips={chips}
                emptyIllustration="orders"
                emptyAction={{ label: t("list.new"), href: newHref }}
                onRowOpen={(row) => router.push(routes.salesInvoices.detail.generate({ id: row.id }) as never)}
                renderCard={renderCard}
                toolbar={
                    <DataTableToolbar
                        searchPlaceholder={t("list.search")}
                        q={tv.q}
                        onQChange={tv.setQ}
                        facets={facets}
                        facetValues={facetValues}
                        onFacetValuesChange={setFacetValues}
                        dateFacets={dateFacets}
                        dateFacetValues={dateFacetValues}
                        onDateFacetChange={setDateFacet}
                        locale={locale}
                        hasActiveFilters={hasActiveFilters}
                        onClearAll={clearAll}
                        chips={chips}
                        filterPanel={filterPanel}
                        onRefresh={() => void list.refetch()}
                        labels={{
                            clearAll: t("list.toolbar.clearAll"),
                            refresh: t("list.toolbar.refresh"),
                            selectedCount: (n) => formatNumber(n, locale),
                            clearFilter: t("list.toolbar.clearFilter"),
                        }}
                        rightSlot={
                            <DataTableViewOptions
                                columns={columnItems}
                                visibility={ui.columnVisibility}
                                onVisibilityChange={ui.setColumnVisibility}
                                density={ui.density}
                                onDensityChange={ui.setDensity}
                                columnOrder={ui.columnOrder}
                                onColumnOrderChange={ui.setColumnOrder}
                                pinnedIds={ui.pinnedIds}
                                onReset={ui.reset}
                                labels={{
                                    trigger: t("list.toolbar.viewOptions"),
                                    columnsHeading: t("list.toolbar.columns"),
                                    densityHeading: t("list.toolbar.density"),
                                    density: {
                                        comfortable: t("list.toolbar.densityComfortable"),
                                        cozy: t("list.toolbar.densityCozy"),
                                        compact: t("list.toolbar.densityCompact"),
                                    },
                                }}
                            />
                        }
                    />
                }
                labels={{
                    empty: {
                        title: t(customerId === null ? "list.empty.title" : "list.empty.customerTitle"),
                        description: t("list.empty.body"),
                    },
                    filtered: { title: t("list.filtered.title"), description: t("list.filtered.body") },
                    clearFiltersLabel: t("list.toolbar.clearAll"),
                    errorTitle: t("list.error"),
                    errorRetry: t("list.retry"),
                    pagination: {
                        rowsPerPage: t("list.pagination.rowsPerPage"),
                        showing: (from, to, total) =>
                            t("list.pagination.showing", {
                                from: formatNumber(from, locale),
                                to: formatNumber(to, locale),
                                total: formatNumber(total, locale),
                            }),
                        selectedOf: () => "",
                        first: t("list.pagination.first"),
                        previous: t("list.pagination.previous"),
                        next: t("list.pagination.next"),
                        last: t("list.pagination.last"),
                        pageOf: (page, lastPage) =>
                            t("list.pagination.pageOf", {
                                page: formatNumber(page, locale),
                                lastPage: formatNumber(lastPage, locale),
                            }),
                    },
                }}
                formatNumber={(value) => formatNumber(value, locale)}
            />
        </FillPage>
    );
}

/** One document on a phone: title and amount, the customer, then the state and what time is left. */
function InvoiceCard({ row, now }: { row: SalesInvoiceSummary; now: number }) {
    const t = useTranslations("SalesInvoices");
    const locale = useLocale() as Locale;
    const deadline = deadlineOf(row, now, t as never, locale);
    return (
        <Link
            prefetch={false}
            href={routes.salesInvoices.detail.generate({ id: row.id }) as never}
            className="flex flex-col gap-2"
        >
            <span className="flex items-center justify-between gap-3 text-ui">
                <span className="truncate font-medium text-foreground">{invoiceTitle(row, t as never, locale)}</span>
                <span className="shrink-0 font-medium text-foreground tabular-nums">{formatMoney(row.grand_total, locale)}</span>
            </span>
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-meta text-muted-foreground">
                <bdi className="truncate">{buyerName(row.buyer) ?? t("noCustomer")}</bdi>
                {row.buyer.phone === null ? null : <BuyerPhone phone={row.buyer.phone} locale={locale} />}
            </span>
            <span className="flex flex-wrap items-center gap-1.5">
                <InvoiceStatusBadges state={row.state} refunded={row.refunded} />
                <InvoiceSeenMark view={row.view} locale={locale} />
                {row.created_via === "mcp" ? <AiBadge label={t("aiDraft")} /> : null}
                {deadline === null ? null : <span className="ms-auto text-meta text-muted-foreground">{deadline}</span>}
            </span>
        </Link>
    );
}
