"use client";

import { OverlayTarget, SegmentedControl, SegmentedControlItem } from "@raayti/panel-kit";
import { lazyComponent } from "@raayti/panel-kit/lazy-module";
import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts, titleValue } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useEffect, useState } from "react";

import { accountSheet } from "#/components/accounts/account-sheet-definition";
import type { BillingDialogState } from "#/components/billing/BillingDialogs";
import { oldestOpenInvoice, ShopBillingTab } from "#/components/billing/ShopBillingTab";
import { Code } from "#/components/Code";
import { GrafanaEmbed } from "#/components/GrafanaEmbed";
import { Kbd } from "#/components/Kbd";
import { PageHeader } from "#/components/PageHeader";
import { Panel } from "#/components/Panel";
import { Reveal } from "#/components/Reveal";
import { AccessTab } from "#/components/shop/AccessTab";
import { DomainsTab } from "#/components/shop/DomainsTab";
import { editShopSheet } from "#/components/shop/edit-shop-sheet-definition";
import { HealthTab } from "#/components/shop/HealthTab";
import { LifecycleTab } from "#/components/shop/LifecycleTab";
import { MembersPanel } from "#/components/shop/MembersPanel";
import { PlanUsageCard } from "#/components/shop/PlanUsageCard";
import { ResetCredentialsDialog } from "#/components/shop/ResetCredentialsDialog";
import { lifecycleActionFor, ShopActionDialogs, type ShopActionRequest } from "#/components/shop/ShopActionDialogs";
import { SelfServeChip } from "#/components/shop/ShopCells";
import { SignupCard } from "#/components/shop/SignupCard";
import { SpeedTab } from "#/components/shop/SpeedTab";
import { UsageTab } from "#/components/shop/UsageTab";
import { StatTile } from "#/components/StatTile";
import { bandLabel, healthBandTone, StatusPill, tenantStatusTone } from "#/components/StatusPill";
import { ShopTicketsTab } from "#/components/support/ShopTicketsTab";
import { TabStrip } from "#/components/TabStrip";
import { Button, IconButton } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import {
    Archive,
    ArrowStart,
    ChevronDown,
    Copy,
    ExternalLink,
    KeyRound,
    Mail,
    MoreHorizontal,
    Pencil,
    Power,
    TriangleAlert,
    Server,
    ShoppingBag,
    UserCheck,
    UserPlus,
    Wallet,
    Wrench,
} from "#/icons";
import { copyText } from "#/lib/clipboard";
import { formatBytes, formatCount, formatMoneyCompact, formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { isEditableTarget } from "#/lib/keyboard";
import { useInvoices, useSendOwnerInvite, useTenant, useTenantMetrics, useTenantUsage } from "#/lib/queries";
import { routes } from "#/lib/routes";
import type { InvoiceListItem, MetricsRange, TenantDetail } from "#/lib/types";

/**
 * recharts (+ d3) is the console's heaviest dependency: the revenue chart is its own chunk,
 * downloaded beside hydration instead of inside it, behind the same block the panel shows while
 * its data loads. `lazyComponent`, not `next/dynamic`: nothing suspends, so the chart is not held
 * back by React's fallback-reveal throttle.
 */
const MetricsChart = lazyComponent(
    () => import("#/components/MetricsChart").then((m) => m.MetricsChart),
    () => <Skeleton className="h-64 w-full" />,
    { preload: true },
);

const TABS = ["overview", "billing", "health", "usage", "speed", "domains", "tickets", "lifecycle", "access"] as const;

/** Trend delta for a tile: first → last point, localized; undefined when it can't be computed. */
function trendOf(series: number[], locale: string, label: string) {
    const value = trendPct(series);
    return value === null ? undefined : { value, display: formatNumber(value, locale), label };
}

/** Percent change between the first and last point of a series, rounded. Null when undefined. */
function trendPct(series: number[]): number | null {
    if (series.length < 2) return null;
    const first = series[0];
    const last = series[series.length - 1];
    if (first === 0) return last === 0 ? 0 : null;
    return Math.round(((last - first) / first) * 100);
}

export function ShopDetailView({ id }: { id: string }) {
    const t = useTranslations("ShopDetail");
    const tc = useTranslations("Common");
    const tenant = useTenant(id);
    const router = useRouter();
    /** Tab lives in the URL (`?tab=`) so reload, back and shared links land on the same view. */
    const [tab, setTab] = useQueryState("tab", parseAsStringLiteral(TABS).withDefault("overview"));
    const [action, setAction] = useState<ShopActionRequest | null>(null);
    const [billingDialog, setBillingDialog] = useState<BillingDialogState>(null);
    const openInvoices = useInvoices({ page: 1, tab: "open", limit: 50 }, id);
    const shop = tenant.data;
    const locale = useLocale() as Locale;
    const tStatus = useTranslations("Tenants");
    const closed = { suspended: "statusSuspended", archived: "statusArchived" } as const;
    const state = shop && shop.status in closed ? tStatus(closed[shop.status as keyof typeof closed]) : null;
    useTabTitle(shop ? titleParts(titleValue(shop.name, locale), state) : null);
    /**
     * One-shot `?do=pay|invoice` from the command palette: derive the billing dialog it asks for
     * (no effect), and drop the param as soon as the operator opens or closes any dialog.
     */
    const [pending, setPending] = useQueryState("do", parseAsStringLiteral(["pay", "invoice"] as const));
    const pendingOldest = pending === "pay" ? oldestOpenInvoice(openInvoices.data?.data ?? []) : null;
    let pendingDialog: BillingDialogState = null;
    if (pending === "invoice" && shop) pendingDialog = { kind: "new", tenantId: shop.id, tenantName: shop.name };
    else if (pendingOldest) pendingDialog = { kind: "pay", invoiceId: pendingOldest.id };
    const activeBillingDialog = billingDialog ?? pendingDialog;
    const onBillingDialog = (next: BillingDialogState) => {
        if (pending) void setPending(null);
        setBillingDialog(next);
    };

    /**
     * `1`–`9` switch tabs; `S` opens suspend / restore / unarchive for the current status; `P` records
     * a payment against the oldest open invoice and `I` starts a new invoice (both on the Billing tab).
     */
    useEffect(() => {
        function onKey(event: KeyboardEvent) {
            if (isEditableTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey || !shop) return;
            /** Inside an open dialog (a radio, a segmented control) a letter must not re-open or reset it. */
            if (event.target instanceof Element && event.target.closest('[role="dialog"],[role="alertdialog"]')) return;
            const index = Number(event.key) - 1;
            if (index >= 0 && index < TABS.length) {
                event.preventDefault();
                void setTab(TABS[index]);
            } else if (event.key === "s" || event.key === "S") {
                event.preventDefault();
                setAction({ action: lifecycleActionFor(shop.status), shop });
            } else if (event.key === "p" || event.key === "P") {
                const oldest = oldestOpenInvoice(openInvoices.data?.data ?? []);
                if (!oldest) return;
                event.preventDefault();
                void setTab("billing");
                setBillingDialog({ kind: "pay", invoiceId: oldest.id });
            } else if (event.key === "i" || event.key === "I") {
                event.preventDefault();
                void setTab("billing");
                setBillingDialog({ kind: "new", tenantId: shop.id, tenantName: shop.name });
            }
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [shop, setTab, openInvoices.data]);

    if (tenant.isPending) return <Skeleton className="h-72 w-full rounded-lg" />;
    if (tenant.isError || !shop) {
        return (
            <EmptyState
                icon={TriangleAlert}
                title={tc("errorTitle")}
                description={tc("error")}
                action={
                    <Button variant="outline" onClick={() => tenant.refetch()}>
                        {tc("retry")}
                    </Button>
                }
            />
        );
    }

    return (
        <Reveal className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
                <Button
                    variant="ghost"
                    size="xs"
                    className="-ms-2 w-fit text-muted-foreground"
                    onClick={() => router.push(routes.tenants.list.generate())}
                >
                    <ArrowStart className="size-3.5" aria-hidden="true" />
                    {t("back")}
                </Button>
                <Header
                    shop={shop}
                    id={id}
                    onAction={setAction}
                    onHealth={() => void setTab("health")}
                    onUsage={() => void setTab("usage")}
                />
            </div>

            {shop.billing.flagged ? (
                <FlaggedBanner
                    shop={shop}
                    oldest={oldestOpenInvoice(openInvoices.data?.data ?? [])}
                    onPay={(invoiceId) => {
                        void setTab("billing");
                        setBillingDialog({ kind: "pay", invoiceId });
                    }}
                    onSuspend={() => setAction({ action: "suspend", shop })}
                />
            ) : null}

            {shop.signup ? (
                <SignupCard
                    shop={shop}
                    onApprove={() => setAction({ action: "maintenance", shop })}
                    onReject={() => setAction({ action: "archive", shop })}
                />
            ) : null}

            <TabStrip
                label={t("tabsLabel")}
                value={tab}
                onChange={(key) => void setTab(key)}
                items={TABS.map((key) => ({ key, label: t(`tab_${key}`) }))}
            />

            <div>
                {tab === "overview" ? <MetricsTab id={id} shop={shop} /> : null}
                {tab === "billing" ? (
                    <ShopBillingTab shop={shop} dialog={activeBillingDialog} onDialog={onBillingDialog} />
                ) : null}
                {tab === "health" ? <HealthTab id={id} /> : null}
                {tab === "usage" ? <UsageTab id={id} /> : null}
                {tab === "speed" ? <SpeedTab id={id} /> : null}
                {tab === "domains" ? <DomainsTab id={id} shop={shop} /> : null}
                {tab === "tickets" ? <ShopTicketsTab shopId={shop.id} /> : null}
                {tab === "lifecycle" ? <LifecycleTab shop={shop} onAction={setAction} /> : null}
                {tab === "access" ? (
                    <div className="flex flex-col gap-6">
                        <MembersPanel shop={shop} />
                        <AccessTab tenantId={shop.id} />
                    </div>
                ) : null}
            </div>

            <ShopActionDialogs request={action} onClose={() => setAction(null)} />
        </Reveal>
    );
}

/** "Due for suspension" banner (§6.4): days past due on the oldest open invoice, plus the two remedies. */
function FlaggedBanner({
    shop,
    oldest,
    onPay,
    onSuspend,
}: {
    shop: TenantDetail;
    oldest: InvoiceListItem | null;
    onPay: (invoiceId: number) => void;
    onSuspend: () => void;
}) {
    const t = useTranslations("Billing");
    const locale = useLocale();
    return (
        <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-lg border border-danger-border bg-danger-subtle px-4 py-2.5 text-sm"
        >
            <TriangleAlert className="size-4 shrink-0 text-danger" aria-hidden="true" />
            <span className="flex-1">
                {oldest
                    ? t("flaggedBanner", {
                          days: formatNumber(oldest.days_overdue, locale),
                          number: oldest.number ?? "",
                      })
                    : t("flaggedBannerShort")}
            </span>
            {oldest ? (
                <Button size="sm" onClick={() => onPay(oldest.id)}>
                    {t("recordPayment")}
                </Button>
            ) : null}
            {shop.status === "active" ? (
                <Button size="sm" variant="outline" tone="danger" onClick={onSuspend}>
                    {t("suspend")}
                </Button>
            ) : null}
        </div>
    );
}

function Header({
    shop,
    id,
    onAction,
    onHealth,
    onUsage,
}: {
    shop: TenantDetail;
    id: string;
    onAction: (request: ShopActionRequest) => void;
    onHealth: () => void;
    onUsage: () => void;
}) {
    const t = useTranslations("ShopDetail");
    const thl = useTranslations("Health");
    const locale = useLocale();
    const tt = useTranslations("Tenants");
    const tl = useTranslations("Lifecycle");
    const th = useTranslations("Handoff");
    const invite = useSendOwnerInvite(id);
    /** «ویرایش فروشگاه» is the `?sheets=shops.edit~<id>` layer: Back closes it, a reload reopens it. */
    const openEdit = editShopSheet.useOpen();
    const [resetOpen, setResetOpen] = useState(false);

    const primaryDomain = (shop.domains.find((d) => d.is_primary) ?? shop.domains[0])?.domain ?? null;
    const shopUrl = primaryDomain ? `https://${primaryDomain}` : null;
    const statusAction = lifecycleActionFor(shop.status);

    return (
        <>
            <PageHeader
                title={shop.name}
                badges={
                    <>
                        <StatusPill tone={tenantStatusTone(shop.status)}>
                            {tt(`status${cap(shop.status)}` as "statusActive")}
                        </StatusPill>
                        {shop.health ? (
                            <button
                                type="button"
                                onClick={onHealth}
                                className="inline-flex items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label={`${thl("title")} · ${bandLabel(thl, shop.health.band)}`}
                            >
                                <StatusPill tone={healthBandTone(shop.health.band)}>
                                    <span className="tabular-nums">
                                        {thl("title")}{" "}
                                        {shop.health.score === null ? "—" : formatNumber(shop.health.score, locale)}
                                    </span>
                                </StatusPill>
                            </button>
                        ) : null}
                        <UsagePill id={id} onOpen={onUsage} />
                        {shop.maintenance_mode ? (
                            <StatusPill tone="warning">
                                <span className="inline-flex items-center gap-1">
                                    <Wrench className="size-3" aria-hidden="true" />
                                    {shop.pause_reason ? tl(`pause_${shop.pause_reason}`) : tl("maintenancePill")}
                                </span>
                            </StatusPill>
                        ) : null}
                        {shop.signup ? <SelfServeChip /> : null}
                    </>
                }
                description={
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <Code>{primaryDomain ?? shop.slug}</Code>
                        <span aria-hidden="true" className="text-faint">
                            ·
                        </span>
                        <span>{shop.plan.name}</span>
                    </span>
                }
                actions={
                    <>
                        <Button
                            variant="primary"
                            disabled={shop.status !== "active"}
                            onClick={() => onAction({ action: "impersonate", shop })}
                        >
                            <UserCheck className="size-4" aria-hidden="true" />
                            {t("impersonate")}
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <IconButton variant="outline" aria-label={t("actions")}>
                                        <MoreHorizontal className="size-4" aria-hidden="true" />
                                    </IconButton>
                                }
                            />
                            <DropdownMenuContent>
                                <DropdownMenuItem onClick={() => openEdit({ id: shop.id })}>
                                    <Pencil className="size-4" aria-hidden="true" />
                                    {t("editShop")}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => invite.mutate(undefined, { onSuccess: (r) => toastInvite(r.sent) })}
                                >
                                    <Mail className="size-4" aria-hidden="true" />
                                    {t("sendInvite")}
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => setResetOpen(true)}>
                                    <KeyRound className="size-4" aria-hidden="true" />
                                    {t("resetCredentials")}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    disabled={shop.status !== "active"}
                                    onClick={() => onAction({ action: "maintenance", shop })}
                                >
                                    <Wrench className="size-4" aria-hidden="true" />
                                    {tl("menu_maintenance")}
                                </DropdownMenuItem>
                                {shopUrl ? <DropdownMenuSeparator /> : null}
                                {shopUrl ? (
                                    <DropdownMenuItem onClick={() => void copyText(shopUrl, th("copied"), th("copyFailed"))}>
                                        <Copy className="size-4" aria-hidden="true" />
                                        {t("copyUrl")}
                                    </DropdownMenuItem>
                                ) : null}
                                {shopUrl ? (
                                    <DropdownMenuItem onClick={() => window.open(shopUrl, "_blank", "noopener")}>
                                        <ExternalLink className="size-4" aria-hidden="true" />
                                        {t("openStorefront")}
                                    </DropdownMenuItem>
                                ) : null}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    variant={statusAction === "suspend" ? "danger" : "default"}
                                    onClick={() => onAction({ action: statusAction, shop })}
                                >
                                    <Power className="size-4" aria-hidden="true" />
                                    {tl(`menu_${statusAction}`)}
                                    <DropdownMenuShortcut>
                                        <Kbd>S</Kbd>
                                    </DropdownMenuShortcut>
                                </DropdownMenuItem>
                                {shop.status !== "archived" ? (
                                    <DropdownMenuItem variant="danger" onClick={() => onAction({ action: "archive", shop })}>
                                        <Archive className="size-4" aria-hidden="true" />
                                        {tl("menu_archive")}
                                    </DropdownMenuItem>
                                ) : null}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </>
                }
            />
            {/** Each opening remounts with fresh state seeded from the shop (no seeding effects). */}
            <editShopSheet.Host shop={shop} />
            <accountSheet.Host />
            <OverlayTarget target={resetOpen ? shop : null}>
                {(shown, { open }) => <ResetCredentialsDialog shop={shown} open={open} onOpenChange={setResetOpen} />}
            </OverlayTarget>
        </>
    );

    function toastInvite(sent: boolean) {
        toast.add({ title: sent ? t("inviteSent") : t("inviteQueuedNoMail"), data: { tone: sent ? "success" : "warning" } });
    }
}

/**
 * Header chip: the shop's last-24h request count, toned by its usage level (5xx rate / latency
 * against the API's bands). Shares the Usage tab's cached query, so it costs no extra request
 * once that tab is open, and opens it on click.
 */
function UsagePill({ id, onOpen }: { id: string; onOpen: () => void }) {
    const t = useTranslations("Usage");
    const locale = useLocale();
    const usage = useTenantUsage(id, "24h");
    const now = usage.data?.current;
    if (!now) return null;
    const tone = now.level === "critical" ? "danger" : now.level === "warning" ? "warning" : "neutral";
    return (
        <button
            type="button"
            onClick={onOpen}
            className="inline-flex items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`${t("pill", { requests: formatCount(now.requests, locale) })} · ${t(`level.${now.level}`)}`}
        >
            <StatusPill tone={tone}>
                <span className="tabular-nums">{t("pill", { requests: formatCount(now.requests, locale) })}</span>
            </StatusPill>
        </button>
    );
}

function MetricsTab({ id, shop }: { id: string; shop: TenantDetail }) {
    const currencyCode = shop.currency_code;
    const t = useTranslations("Metrics");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const [range, setRange] = useState<MetricsRange>("30d");
    const metrics = useTenantMetrics(id, range);

    const revenueSeries = metrics.data?.series.map((point) => point.revenue) ?? [];
    const ordersSeries = metrics.data?.series.map((point) => point.orders) ?? [];

    return (
        <div className="flex flex-col gap-5">
            <SegmentedControl aria-label={t("range")} value={range} onValueChange={setRange} className="self-start">
                {(["7d", "30d", "90d", "12m"] as const).map((r) => (
                    <SegmentedControlItem key={r} value={r}>
                        {t(`range${r}` as "range30d")}
                    </SegmentedControlItem>
                ))}
            </SegmentedControl>

            {metrics.isError ? (
                <EmptyState
                    icon={TriangleAlert}
                    title={tc("errorTitle")}
                    description={tc("error")}
                    action={
                        <Button variant="outline" onClick={() => metrics.refetch()}>
                            {tc("retry")}
                        </Button>
                    }
                />
            ) : (
                <div className="grid auto-rows-fr grid-cols-2 gap-3 xl:grid-cols-4">
                    {metrics.isPending || !metrics.data ? (
                        ["s1", "s2", "s3", "s4"].map((k) => <Skeleton key={k} className="h-[8.375rem] rounded-lg" />)
                    ) : (
                        <>
                            <StatTile
                                label={t("revenue")}
                                icon={Wallet}
                                tone="accent"
                                countUp={{
                                    to: metrics.data.kpis.revenue,
                                    format: (n: number) => formatMoneyCompact(n, locale, currencyCode),
                                }}
                                empty={metrics.data.kpis.revenue === 0}
                                spark={revenueSeries}
                                trend={trendOf(revenueSeries, locale, t("trendRange"))}
                            />
                            <StatTile
                                label={t("orders")}
                                icon={ShoppingBag}
                                countUp={{ to: metrics.data.kpis.orders, format: (n: number) => formatCount(n, locale) }}
                                empty={metrics.data.kpis.orders === 0}
                                spark={ordersSeries}
                                trend={trendOf(ordersSeries, locale, t("trendRange"))}
                            />
                            <StatTile
                                label={t("customersNew")}
                                icon={UserPlus}
                                countUp={{ to: metrics.data.kpis.customers_new, format: (n: number) => formatCount(n, locale) }}
                                empty={metrics.data.kpis.customers_new === 0}
                            />
                            <StatTile
                                label={t("storage")}
                                icon={Server}
                                value={formatBytes(metrics.data.kpis.storage_bytes, locale)}
                                empty={metrics.data.kpis.storage_bytes === 0}
                            />
                        </>
                    )}
                </div>
            )}

            <Panel title={t("chartTitle")}>
                {metrics.data ? <MetricsChart metrics={metrics.data} /> : <Skeleton className="h-64 w-full" />}
            </Panel>

            <PlanUsageCard shop={shop} />

            <details className="mission-panel group p-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm">
                    <span>
                        <span className="font-medium">{t("opsPanel")}</span>
                        <span className="ms-2 text-muted-foreground text-xs">{t("opsPanelHint")}</span>
                    </span>
                    <ChevronDown
                        className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
                        aria-hidden="true"
                    />
                </summary>
                <div className="mt-3">
                    <GrafanaEmbed tenantId={Number(id)} />
                </div>
            </details>
        </div>
    );
}

function cap(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
}
