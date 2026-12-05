"use client";

import { SettledTableBody } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { useQueryStates } from "nuqs";
import { useEffect, useRef, useState } from "react";

import { Pager } from "#/components/billing/ListParts";
import { Code } from "#/components/Code";
import { ListFrame } from "#/components/ListFrame";
import { Money } from "#/components/Money";
import { PageHeader } from "#/components/PageHeader";
import { FilterBar, Page } from "#/components/Panel";
import { lifecycleActionFor, ShopActionDialogs, type ShopActionRequest } from "#/components/shop/ShopActionDialogs";
import { BalanceCell, SelfServeChip, ShopNameCell, ShopStatusCell } from "#/components/shop/ShopCells";
import { Sparkline } from "#/components/Sparkline";
import { bandLabel, HealthScore } from "#/components/StatusPill";
import { TabStrip } from "#/components/TabStrip";
import { Button, IconButton } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { TABLE_HEAD_TRIGGER_CLASS, Table, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import {
    ChevronDown,
    ChevronsUpDown,
    Columns3,
    ChevronUp,
    Copy,
    Eye,
    MoreHorizontal,
    Power,
    Store,
    TriangleAlert,
    UserCheck,
    Wrench,
} from "#/icons";
import { copyText } from "#/lib/clipboard";
import { useColumnPrefs } from "#/lib/column-prefs";
import { formatBytes, formatNumber } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { isEditableTarget } from "#/lib/keyboard";
import { usePlans, useTenants } from "#/lib/queries";
import { routes } from "#/lib/routes";
import {
    HEALTH_FILTERS,
    parseSort,
    SHOP_SOURCES,
    type ShopSource,
    type Sort,
    type SortField,
    TENANT_TABS,
    tenantsUrlState,
} from "#/lib/tenants-url-state";
import type { TenantListItem } from "#/lib/types";
import { cn } from "#/lib/utils";

/** Sentinel value for the "all" / no-filter option (base-ui Select needs a non-empty value). */
const ALL = "all";

/** Optional columns, hidden by default to recover width (visible on shop detail); toggled via "Columns". */
type OptionalColumn = "domain" | "storage";
const OPTIONAL_COLUMNS: Record<OptionalColumn, boolean> = { domain: false, storage: false };

/** Toolbar filter dropdown built on the base-ui `Select` primitive. `all` clears the filter. */
function FilterSelect({
    label,
    allLabel,
    value,
    onChange,
    options,
    loading,
}: {
    label: string;
    /** Menu label of the clear-filter item ("All plans"); the trigger still shows `label` when cleared. */
    allLabel: string;
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
    loading?: boolean;
}) {
    /** Include the "all" sentinel so `SelectValue` resolves its label (the filter name) too. */
    const items = [{ value: ALL, label }, ...options];
    return (
        <Select value={value || ALL} onValueChange={(next) => onChange(next === ALL ? "" : String(next))} items={items}>
            <SelectTrigger className="w-36" loading={loading} aria-label={label}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value={ALL}>{allLabel}</SelectItem>
                {options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                        {option.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

/** Sortable column header — caret reflects the active direction (server-orderable columns only). */
function SortHeader({
    field,
    label,
    sort,
    onSort,
    className,
}: {
    field: SortField;
    label: string;
    sort: Sort;
    onSort: (field: SortField) => void;
    className?: string;
}) {
    const active = sort?.field === field;
    const Icon = !active ? ChevronsUpDown : sort.dir === "asc" ? ChevronUp : ChevronDown;
    return (
        <TableHead className={className}>
            <button
                type="button"
                onClick={() => onSort(field)}
                data-table-head-trigger=""
                className={cn(TABLE_HEAD_TRIGGER_CLASS, active && "text-foreground")}
            >
                {label}
                <Icon className={cn("size-3.5", active ? "text-foreground" : "text-faint")} aria-hidden="true" />
            </button>
        </TableHead>
    );
}

export function TenantsListView() {
    const t = useTranslations("Tenants");
    const tc = useTranslations("Common");
    const thl = useTranslations("Health");
    const locale = useLocale();
    const router = useRouter();
    /**
     * Toolbar state lives in the URL (C12) so filters, sort and page survive reload / back and views
     * are shareable. The search box keeps a local draft and writes `q` debounced (250ms).
     */
    const [url, setUrl] = useQueryStates(tenantsUrlState, { history: "replace" });
    const { tab, page } = url;
    const [action, setAction] = useState<ShopActionRequest | null>(null);
    const planId = url.plan ? String(url.plan) : "";
    const q = url.q;
    const sort = parseSort(url.sort);
    const [qDraft, setQDraft] = useState(q);
    const [selected, setSelected] = useState(-1);

    useEffect(() => {
        if (qDraft === q) return;
        const id = window.setTimeout(() => void setUrl({ q: qDraft || null, page: null }), 250);
        return () => window.clearTimeout(id);
    }, [qDraft, q, setUrl]);
    const bodyRef = useRef<HTMLTableSectionElement>(null);

    const plans = usePlans();
    const tenants = useTenants({
        page,
        q: q || undefined,
        tab,
        planId: planId ? Number(planId) : undefined,
        sort: sort ? `${sort.field}:${sort.dir}` : undefined,
        billing: url.billing ?? undefined,
        health: url.health ?? undefined,
        maintenance: url.maintenance ?? undefined,
        source: url.source ?? undefined,
    });
    const [columns, setColumn] = useColumnPrefs("platform.tenants.columns", OPTIONAL_COLUMNS);
    const colCount = 9 + (columns.domain ? 1 : 0) + (columns.storage ? 1 : 0);
    const rows = tenants.data?.data ?? [];

    function onSort(field: SortField) {
        const next = sort?.field === field ? { field, dir: sort.dir === "asc" ? "desc" : "asc" } : { field, dir: "asc" };
        void setUrl({ sort: `${next.field}:${next.dir}`, page: null });
    }

    function setPage(next: number) {
        void setUrl({ page: next <= 1 ? null : next });
    }

    /** Reset the keyboard selection whenever the result set changes. */
    // oxlint-disable-next-line react/exhaustive-deps -- re-clamp selection only when the row set identity changes
    useEffect(() => {
        setSelected(-1);
    }, [tenants.data]);

    /** `j` / `k` move the row selection, `Enter` opens it, `Esc` clears — ignored while typing in a field. */
    useEffect(() => {
        function onKey(event: KeyboardEvent) {
            if (isEditableTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
            if (rows.length === 0) return;
            if (event.key === "j") {
                event.preventDefault();
                setSelected((index) => Math.min(rows.length - 1, index + 1));
            } else if (event.key === "k") {
                event.preventDefault();
                setSelected((index) => Math.max(0, index < 0 ? 0 : index - 1));
            } else if (event.key === "Enter" && selected >= 0 && rows[selected]) {
                event.preventDefault();
                router.push(routes.tenants.detail.generate({ id: rows[selected].id }));
            } else if (event.key === "." && selected >= 0) {
                event.preventDefault();
                bodyRef.current?.querySelector<HTMLElement>(`[data-row="${selected}"] [data-row-actions]`)?.click();
            } else if (event.key === "Escape") {
                setSelected(-1);
            }
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [rows, selected, router]);

    /** Keep the selected row scrolled into view. */
    useEffect(() => {
        if (selected < 0) return;
        bodyRef.current?.querySelector<HTMLElement>(`[data-row="${selected}"]`)?.scrollIntoView({ block: "nearest" });
    }, [selected]);

    return (
        <Page fill>
            <PageHeader
                title={t("title")}
                description={t("subtitle")}
                actions={
                    <Button variant="primary" onClick={() => router.push(routes.tenants.create.generate())}>
                        <Store className="size-4" aria-hidden="true" />
                        {t("newShop")}
                    </Button>
                }
            />

            <TabStrip
                label={t("tabsLabel")}
                value={tab}
                onChange={(key) => void setUrl({ tab: key === "live" ? null : key, page: null })}
                items={TENANT_TABS.map((key) => ({
                    key,
                    label: t(`tab_${key}`),
                    count: tenants.data?.meta.tab_counts?.[key],
                }))}
            />

            <FilterBar
                end={
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <Button variant="outline" className="max-sm:hidden">
                                    <Columns3 className="size-4" aria-hidden="true" />
                                    {t("columns")}
                                </Button>
                            }
                        />
                        <DropdownMenuContent align="end">
                            <DropdownMenuCheckboxItem
                                checked={columns.domain}
                                onCheckedChange={(checked) => setColumn("domain", checked === true)}
                            >
                                {t("colDomain")}
                            </DropdownMenuCheckboxItem>
                            <DropdownMenuCheckboxItem
                                checked={columns.storage}
                                onCheckedChange={(checked) => setColumn("storage", checked === true)}
                            >
                                {t("colStorage")}
                            </DropdownMenuCheckboxItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                }
            >
                <Input
                    value={qDraft}
                    onChange={(event) => setQDraft(event.target.value)}
                    placeholder={t("searchPlaceholder")}
                    aria-label={t("searchPlaceholder")}
                    data-list-search
                    className="min-w-full flex-1 sm:min-w-48"
                />
                <FilterSelect
                    label={t("filterPlan")}
                    allLabel={t("planAll")}
                    value={planId}
                    onChange={(next) => void setUrl({ plan: next ? Number(next) : null, page: null })}
                    loading={plans.isPending}
                    options={(plans.data ?? []).map((plan) => ({ value: String(plan.id), label: plan.name }))}
                />
                <FilterSelect
                    label={t("filterBilling")}
                    allLabel={t("billingAll")}
                    value={url.billing ?? ""}
                    onChange={(next) =>
                        void setUrl({ billing: next === "overdue" || next === "flagged" ? next : null, page: null })
                    }
                    options={[
                        { value: "overdue", label: t("billingOverdue") },
                        { value: "flagged", label: t("billingFlagged") },
                    ]}
                />
                <FilterSelect
                    label={t("filterHealth")}
                    allLabel={t("healthAll")}
                    value={url.health ?? ""}
                    onChange={(next) =>
                        void setUrl({
                            health: (HEALTH_FILTERS as readonly string[]).includes(next)
                                ? (next as (typeof HEALTH_FILTERS)[number])
                                : null,
                            page: null,
                        })
                    }
                    options={HEALTH_FILTERS.map((band) => ({ value: band, label: bandLabel(thl, band) }))}
                />
                <FilterSelect
                    label={t("filterSource")}
                    allLabel={t("sourceAll")}
                    value={url.source ?? ""}
                    onChange={(next) =>
                        void setUrl({
                            source: (SHOP_SOURCES as readonly string[]).includes(next) ? (next as ShopSource) : null,
                            page: null,
                        })
                    }
                    options={SHOP_SOURCES.map((source) => ({ value: source, label: t(`source_${source}`) }))}
                />
                <label className="inline-flex h-9 items-center gap-2 rounded-md px-1 text-muted-foreground text-sm">
                    <Switch
                        checked={url.maintenance === true}
                        onCheckedChange={(checked) => void setUrl({ maintenance: checked ? true : null, page: null })}
                    />
                    {t("maintenanceOnly")}
                </label>
            </FilterBar>

            <ListFrame busy={tenants.isPlaceholderData} rows={rows.length} meta={tenants.data?.meta} pending={tenants.isPending}>
                {tenants.isError ? (
                    <EmptyState
                        icon={TriangleAlert}
                        title={tc("errorTitle")}
                        description={t("errorBody")}
                        action={
                            <Button variant="outline" onClick={() => tenants.refetch()}>
                                {tc("retry")}
                            </Button>
                        }
                    />
                ) : !tenants.isPending && rows.length === 0 ? (
                    <EmptyState
                        icon={Store}
                        title={t("empty")}
                        action={<Button onClick={() => router.push(routes.tenants.create.generate())}>{t("newShop")}</Button>}
                    />
                ) : (
                    <div className="mission-panel overflow-hidden">
                        <Table className="console-table">
                            <TableHeader>
                                <TableRow>
                                    <SortHeader field="name" label={t("colName")} sort={sort} onSort={onSort} />
                                    <SortHeader field="status" label={t("colStatus")} sort={sort} onSort={onSort} />
                                    <TableHead>{t("colPlan")}</TableHead>
                                    <SortHeader field="health_score" label={t("colHealth")} sort={sort} onSort={onSort} />
                                    <SortHeader
                                        field="billing_balance_due"
                                        label={t("colBalance")}
                                        sort={sort}
                                        onSort={onSort}
                                        className="text-end"
                                    />
                                    {columns.domain ? <TableHead>{t("colDomain")}</TableHead> : null}
                                    <TableHead className="text-end">{t("colOrders")}</TableHead>
                                    <TableHead className="text-end">{t("colRevenue")}</TableHead>
                                    {columns.storage ? <TableHead className="text-end">{t("colStorage")}</TableHead> : null}
                                    <TableHead className="hidden text-end xl:table-cell">{t("colTrend")}</TableHead>
                                    <TableHead className="console-sticky-end">
                                        <span className="sr-only">{t("colActions")}</span>
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            {/**
                             * Skeleton rows only on the very first load. A tab / filter / sort / page switch keeps
                             * the previous rows on screen (dimmed by the frame) until the next page lands.
                             */}
                            <SettledTableBody ref={bodyRef}>
                                {tenants.isPending
                                    ? ["r1", "r2", "r3", "r4", "r5", "r6"].map((k) => (
                                          <TableRow key={k}>
                                              <TableCell colSpan={colCount}>
                                                  <Skeleton className="h-5 w-full" />
                                              </TableCell>
                                          </TableRow>
                                      ))
                                    : rows.map((shop, index) => (
                                          <ShopRow
                                              key={shop.id}
                                              onAction={setAction}
                                              shop={shop}
                                              index={index}
                                              selected={index === selected}
                                              locale={locale}
                                              t={t}
                                              columns={columns}
                                          />
                                      ))}
                            </SettledTableBody>
                        </Table>
                    </div>
                )}
            </ListFrame>

            {tenants.data ? (
                <Pager
                    page={tenants.data.meta.page}
                    limit={tenants.data.meta.limit}
                    total={tenants.data.meta.total}
                    lastPage={tenants.data.meta.lastPage}
                    onPage={setPage}
                />
            ) : null}

            <ShopActionDialogs request={action} onClose={() => setAction(null)} />
        </Page>
    );
}

function ShopRow({
    shop,
    index,
    selected,
    locale,
    t,
    onAction,
    columns,
}: {
    columns: Record<OptionalColumn, boolean>;
    shop: TenantListItem;
    onAction: (request: ShopActionRequest) => void;
    index: number;
    selected: boolean;
    locale: string;
    t: ReturnType<typeof useTranslations<"Tenants">>;
}) {
    const tl = useTranslations("Lifecycle");
    const th = useTranslations("Handoff");
    const statusAction = lifecycleActionFor(shop.status);

    return (
        <TableRow
            data-row={index}
            data-selected={selected || undefined}
            className={cn("transition-colors hover:bg-accent", selected && "bg-selected hover:bg-selected-hover")}
        >
            <TableCell>
                <ShopNameCell
                    id={shop.id}
                    name={shop.name}
                    slug={shop.slug}
                    badge={shop.signup ? <SelfServeChip /> : undefined}
                />
            </TableCell>
            <TableCell>
                <ShopStatusCell
                    status={shop.status}
                    maintenance={shop.maintenance_mode}
                    maintenanceMessage={shop.maintenance_message}
                    pauseReason={shop.pause_reason}
                />
            </TableCell>
            <TableCell>
                <div className="flex flex-col gap-0.5">
                    <span>{shop.plan.name}</span>
                    {shop.subscription ? (
                        <span className="text-muted-foreground text-xs">
                            {t(`cycle_${shop.subscription.billing_cycle}` as "cycle_monthly")}
                        </span>
                    ) : null}
                </div>
            </TableCell>
            <TableCell>
                <HealthScore health={shop.health} />
            </TableCell>
            <TableCell className="text-end">
                <BalanceCell billing={shop.billing} />
            </TableCell>
            {columns.domain ? (
                <TableCell className="max-w-48">
                    {shop.primary_domain ? (
                        <Code bare className="text-muted-foreground text-xs">
                            {shop.primary_domain}
                        </Code>
                    ) : (
                        <span className="text-faint">—</span>
                    )}
                </TableCell>
            ) : null}
            <TableCell className="text-end">{formatNumber(shop.kpis.orders_30d, locale)}</TableCell>
            <TableCell className="text-end">
                <Money value={shop.kpis.revenue_30d} currency={shop.currency_code} compact />
            </TableCell>
            {columns.storage ? <TableCell className="text-end">{formatBytes(shop.kpis.storage_bytes, locale)}</TableCell> : null}
            <TableCell className="hidden xl:table-cell">
                <div className="flex justify-end">
                    {shop.spark.some((v) => v > 0) ? (
                        <Sparkline data={shop.spark} width={72} height={22} strokeClass="stroke-sparkline" />
                    ) : (
                        <span className="text-faint">—</span>
                    )}
                </div>
            </TableCell>
            <TableCell className="console-sticky-end text-end">
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <IconButton variant="ghost" data-row-actions aria-label={t("rowActions", { name: shop.name })}>
                                <MoreHorizontal className="size-4" aria-hidden="true" />
                            </IconButton>
                        }
                    />
                    <DropdownMenuContent>
                        <DropdownMenuItem render={<Link href={routes.tenants.detail.generate({ id: shop.id })} />}>
                            <Eye className="size-4" aria-hidden="true" />
                            {t("open")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            disabled={shop.status !== "active"}
                            onClick={() => onAction({ action: "impersonate", shop })}
                        >
                            <UserCheck className="size-4" aria-hidden="true" />
                            {t("impersonate")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            disabled={shop.status !== "active"}
                            onClick={() => onAction({ action: "maintenance", shop })}
                        >
                            <Wrench className="size-4" aria-hidden="true" />
                            {tl("menu_maintenance")}
                        </DropdownMenuItem>
                        {shop.primary_domain ? (
                            <DropdownMenuItem
                                onClick={() => void copyText(`https://${shop.primary_domain}`, th("copied"), th("copyFailed"))}
                            >
                                <Copy className="size-4" aria-hidden="true" />
                                {t("copyUrl")}
                            </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            variant={statusAction === "suspend" ? "danger" : "default"}
                            onClick={() => onAction({ action: statusAction, shop })}
                        >
                            <Power className="size-4" aria-hidden="true" />
                            {tl(`menu_${statusAction}`)}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </TableCell>
        </TableRow>
    );
}
