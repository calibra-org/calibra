"use client";

import { useLocale, useTranslations } from "next-intl";
import { useQueryStates } from "nuqs";
import { useEffect, useRef, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { bandLabel } from "#/components/shop/HealthTab";
import { lifecycleActionFor, ShopActionDialogs, type ShopActionRequest } from "#/components/shop/ShopActionDialogs";
import { Sparkline } from "#/components/Sparkline";
import { healthBandTone, StatusPill, tenantStatusTone } from "#/components/StatusPill";
import { Button } from "#/components/ui/button";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import {
    ChevronDown,
    ChevronEnd,
    ChevronStart,
    ChevronsUpDown,
    Columns3,
    ChevronUp,
    Copy,
    ExternalLink,
    MoreHorizontal,
    Power,
    Store,
    TriangleAlert,
    UserCheck,
    Wrench,
} from "#/icons";
import { copyText } from "#/lib/clipboard";
import { useColumnPrefs } from "#/lib/column-prefs";
import {
    billingTodayIso,
    calendarDaysBetween,
    formatBytes,
    pageRange,
    formatMoney,
    formatMoneyExact,
    formatNumber,
} from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { isEditableTarget } from "#/lib/keyboard";
import { usePlans, useTenants } from "#/lib/queries";
import { HEALTH_FILTERS, parseSort, type Sort, type SortField, TENANT_TABS, tenantsUrlState } from "#/lib/tenants-url-state";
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
    value,
    onChange,
    options,
    loading,
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
    loading?: boolean;
}) {
    /** Include the "all" sentinel so `SelectValue` resolves its label (the filter name) too. */
    const items = [{ value: ALL, label }, ...options];
    return (
        <Select value={value || ALL} onValueChange={(next) => onChange(next === ALL ? "" : String(next))} items={items}>
            <SelectTrigger className="w-44" loading={loading} aria-label={label}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value={ALL}>{label}</SelectItem>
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
                className={cn(
                    "inline-flex items-center gap-1 outline-none hover:text-foreground focus-visible:text-foreground",
                    className?.includes("text-end") && "flex-row-reverse",
                )}
            >
                {label}
                <Icon className={cn("size-3.5", active ? "text-foreground" : "text-muted-foreground/40")} aria-hidden="true" />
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
                router.push(`/tenants/${rows[selected].id}`);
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
        <div className="flex flex-col gap-4">
            <PageHeader
                title={t("title")}
                actions={
                    <Button onClick={() => router.push("/tenants/new")}>
                        <Store className="size-4" aria-hidden="true" />
                        {t("newShop")}
                    </Button>
                }
            />

            <div className="flex gap-1 overflow-x-auto border-border border-b" role="tablist" aria-label={t("tabsLabel")}>
                {TENANT_TABS.map((key) => {
                    const count = tenants.data?.meta.tab_counts?.[key];
                    return (
                        <button
                            key={key}
                            type="button"
                            role="tab"
                            aria-selected={tab === key}
                            onClick={() => void setUrl({ tab: key === "live" ? null : key, page: null })}
                            className={cn(
                                "-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors",
                                tab === key
                                    ? "border-primary font-medium text-foreground"
                                    : "border-transparent text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {t(`tab_${key}`)}
                            {count !== undefined ? (
                                <span className="rounded bg-muted px-1.5 text-[11px] tabular-nums">
                                    {formatNumber(count, locale)}
                                </span>
                            ) : null}
                        </button>
                    );
                })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <Input
                    value={qDraft}
                    onChange={(event) => setQDraft(event.target.value)}
                    placeholder={t("searchPlaceholder")}
                    aria-label={t("searchPlaceholder")}
                    data-list-search
                    className="max-w-xs"
                />
                <FilterSelect
                    label={t("filterPlan")}
                    value={planId}
                    onChange={(next) => void setUrl({ plan: next ? Number(next) : null, page: null })}
                    loading={plans.isPending}
                    options={(plans.data ?? []).map((plan) => ({ value: String(plan.id), label: plan.name }))}
                />
                <FilterSelect
                    label={t("filterBilling")}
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
                <label className="inline-flex items-center gap-2 text-muted-foreground text-sm">
                    <Switch
                        checked={url.maintenance === true}
                        onCheckedChange={(checked) => void setUrl({ maintenance: checked ? true : null, page: null })}
                    />
                    {t("maintenanceOnly")}
                </label>
                <div className="ms-auto">
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <Button variant="outline" size="sm">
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
                </div>
            </div>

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
                    action={<Button onClick={() => router.push("/tenants/new")}>{t("newShop")}</Button>}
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
                                <TableHead className="text-end">{t("colTrend")}</TableHead>
                                <TableHead>
                                    <span className="sr-only">{t("colActions")}</span>
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody ref={bodyRef}>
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
                        </TableBody>
                    </Table>
                </div>
            )}

            {tenants.data && tenants.data.meta.total > 0 ? (
                <div className="flex items-center justify-end gap-2 text-sm">
                    <span className="me-2 text-muted-foreground tabular-nums">
                        {t("pageRange", {
                            ...pageRange(tenants.data.meta.page, tenants.data.meta.limit, tenants.data.meta.total, locale),
                        })}
                    </span>
                    {tenants.data.meta.lastPage > 1 ? (
                        <>
                            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                                <ChevronStart className="size-4" aria-hidden="true" />
                                {tc("previous")}
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={page >= tenants.data.meta.lastPage}
                                onClick={() => setPage(page + 1)}
                            >
                                {tc("next")}
                                <ChevronEnd className="size-4" aria-hidden="true" />
                            </Button>
                        </>
                    ) : null}
                </div>
            ) : null}

            <ShopActionDialogs request={action} onClose={() => setAction(null)} />
        </div>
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
            className={cn("transition-colors hover:bg-accent/40", selected && "bg-accent/60 ring-1 ring-primary/30 ring-inset")}
        >
            <TableCell>
                <Link href={`/tenants/${shop.id}`} className="font-medium hover:underline">
                    {shop.name}
                </Link>
                <div className="font-mono text-muted-foreground text-xs">{shop.slug}</div>
            </TableCell>
            <TableCell>
                <span className="inline-flex items-center gap-1.5">
                    <StatusPill tone={tenantStatusTone(shop.status)}>
                        {t(`status${cap(shop.status)}` as "statusActive")}
                    </StatusPill>
                    {shop.maintenance_mode ? (
                        <Tooltip>
                            <TooltipTrigger render={<span className="inline-flex text-warning" />}>
                                <Wrench className="size-3.5" aria-label={tl("maintenancePill")} />
                            </TooltipTrigger>
                            <TooltipContent>{shop.maintenance_message || tl("maintenancePill")}</TooltipContent>
                        </Tooltip>
                    ) : null}
                </span>
            </TableCell>
            <TableCell className="text-muted-foreground text-sm">
                {shop.plan.name}
                {shop.subscription ? (
                    <div className="text-xs">{t(`cycle_${shop.subscription.billing_cycle}` as "cycle_monthly")}</div>
                ) : null}
            </TableCell>
            <TableCell>
                <HealthCell health={shop.health} locale={locale} />
            </TableCell>
            <TableCell className="text-end tabular-nums">
                {shop.billing.balance_due > 0 ? (
                    <span className={shop.billing.overdue_since ? "text-danger" : undefined}>
                        {formatMoneyExact(shop.billing.balance_due, locale)}
                    </span>
                ) : (
                    <span className="text-muted-foreground/50">—</span>
                )}
                {shop.billing.overdue_since ? (
                    <div className="text-danger text-xs">
                        {t("overdueDays", {
                            n: formatNumber(calendarDaysBetween(shop.billing.overdue_since, billingTodayIso()), locale),
                        })}
                    </div>
                ) : null}
            </TableCell>
            {columns.domain ? (
                <TableCell className="max-w-44 truncate text-start font-mono text-muted-foreground text-xs" dir="ltr">
                    {shop.primary_domain ?? "—"}
                </TableCell>
            ) : null}
            <TableCell className="text-end tabular-nums">{formatNumber(shop.kpis.orders_30d, locale)}</TableCell>
            <TableCell className="text-end tabular-nums">
                {formatMoney(shop.kpis.revenue_30d, shop.currency_code, locale)}
            </TableCell>
            {columns.storage ? (
                <TableCell className="text-end tabular-nums">{formatBytes(shop.kpis.storage_bytes, locale)}</TableCell>
            ) : null}
            <TableCell>
                <div className="flex justify-end">
                    {shop.spark.some((v) => v > 0) ? (
                        <Sparkline data={shop.spark} width={72} height={22} strokeClass="stroke-accent-cyan" />
                    ) : (
                        <span className="text-muted-foreground/50 text-xs">—</span>
                    )}
                </div>
            </TableCell>
            <TableCell className="text-end">
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <Button
                                variant="ghost"
                                size="icon"
                                data-row-actions
                                aria-label={t("rowActions", { name: shop.name })}
                            >
                                <MoreHorizontal className="size-4" aria-hidden="true" />
                            </Button>
                        }
                    />
                    <DropdownMenuContent>
                        <DropdownMenuItem render={<Link href={`/tenants/${shop.id}`} />}>
                            <ExternalLink className="size-4" aria-hidden="true" />
                            {t("open")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            disabled={shop.status !== "active"}
                            onClick={() => onAction({ action: "impersonate", shop })}
                        >
                            <UserCheck className="size-4" aria-hidden="true" />
                            {t("impersonate")}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            variant={statusAction === "suspend" ? "danger" : "default"}
                            onClick={() => onAction({ action: statusAction, shop })}
                        >
                            <Power className="size-4" aria-hidden="true" />
                            {tl(`menu_${statusAction}`)}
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
                    </DropdownMenuContent>
                </DropdownMenu>
            </TableCell>
        </TableRow>
    );
}

/** Score number + band dot (text + colour, never colour alone); "—" until the shop is first scored. */
function HealthCell({ health, locale }: { health: TenantListItem["health"]; locale: string }) {
    const t = useTranslations("Health");
    if (!health) return <span className="text-muted-foreground/50 text-xs">—</span>;
    const tone = healthBandTone(health.band);
    return (
        <span className="inline-flex items-center gap-1.5 tabular-nums" title={bandLabel(t, health.band)}>
            <span
                className={cn(
                    "size-2 rounded-full",
                    tone === "success" && "bg-success",
                    tone === "warning" && "bg-warning",
                    tone === "danger" && "bg-danger",
                    tone === "neutral" && "bg-muted-foreground/40",
                )}
                aria-hidden="true"
            />
            <span className="font-medium">{health.score === null ? "—" : formatNumber(health.score, locale)}</span>
            <span className="sr-only">{bandLabel(t, health.band)}</span>
        </span>
    );
}

function cap(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
}
