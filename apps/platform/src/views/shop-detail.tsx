"use client";

import { motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { type FormEvent, useEffect, useState } from "react";

import type { BillingDialogState } from "#/components/billing/BillingDialogs";
import { oldestOpenInvoice, ShopBillingTab } from "#/components/billing/ShopBillingTab";
import { GrafanaEmbed } from "#/components/GrafanaEmbed";
import { MetricsChart } from "#/components/MetricsChart";
import { PageHeader } from "#/components/PageHeader";
import { Reveal } from "#/components/Reveal";
import { AccessTab } from "#/components/shop/AccessTab";
import { EditShopSheet } from "#/components/shop/EditShopSheet";
import { LifecycleTab } from "#/components/shop/LifecycleTab";
import { PlanUsageCard } from "#/components/shop/PlanUsageCard";
import { ResetCredentialsDialog } from "#/components/shop/ResetCredentialsDialog";
import { lifecycleActionFor, ShopActionDialogs, type ShopActionRequest } from "#/components/shop/ShopActionDialogs";
import { StatCard } from "#/components/StatCard";
import { StatusPill, tenantStatusTone, tlsStatusTone } from "#/components/StatusPill";
import { Button } from "#/components/ui/button";
import { Card, CardContent } from "#/components/ui/card";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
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
    Plus,
    Power,
    RefreshCw,
    Trash2,
    TriangleAlert,
    UserCheck,
    Wrench,
} from "#/icons";
import { copyText } from "#/lib/clipboard";
import { formatBytes, formatMoney, formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { isEditableTarget } from "#/lib/keyboard";
import {
    useAttachDomain,
    useDetachDomain,
    useInvoices,
    useRecheckDomain,
    useSendOwnerInvite,
    useTenant,
    useTenantMetrics,
} from "#/lib/queries";
import type { InvoiceListItem, MetricsRange, TenantDetail } from "#/lib/types";
import { cn } from "#/lib/utils";

const TABS = ["overview", "billing", "domains", "lifecycle", "access"] as const;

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

    /**
     * `1`–`5` switch tabs; `S` opens suspend / restore / unarchive for the current status; `P` records
     * a payment against the oldest open invoice and `I` starts a new invoice (both on the Billing tab).
     */
    useEffect(() => {
        function onKey(event: KeyboardEvent) {
            if (isEditableTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey || !shop) return;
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
        <Reveal>
            <Button variant="ghost" size="sm" className="mb-2" onClick={() => router.push("/tenants")}>
                <ArrowStart className="size-4" aria-hidden="true" />
                {t("back")}
            </Button>

            <Header shop={shop} id={id} onAction={setAction} />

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

            <div className="mt-6 flex gap-1 overflow-x-auto border-border border-b" role="tablist">
                {TABS.map((key, index) => (
                    <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={tab === key}
                        onClick={() => void setTab(key)}
                        className={cn(
                            "relative flex items-center gap-1.5 whitespace-nowrap px-3 py-2 text-sm transition-colors",
                            tab === key ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {t(`tab_${key}`)}
                        <kbd className="hidden font-mono text-[10px] text-muted-foreground/60 md:inline">{index + 1}</kbd>
                        {tab === key ? (
                            <motion.span
                                layoutId="tab-underline"
                                className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-primary"
                                aria-hidden="true"
                            />
                        ) : null}
                    </button>
                ))}
            </div>

            <div className="mt-5">
                {tab === "overview" ? <MetricsTab id={id} shop={shop} /> : null}
                {tab === "billing" ? <ShopBillingTab shop={shop} dialog={billingDialog} onDialog={setBillingDialog} /> : null}
                {tab === "domains" ? <DomainsTab id={id} shop={shop} /> : null}
                {tab === "lifecycle" ? <LifecycleTab shop={shop} onAction={setAction} /> : null}
                {tab === "access" ? <AccessTab tenantId={shop.id} /> : null}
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
            className="mt-4 flex flex-wrap items-center gap-3 rounded-md border border-danger/40 bg-danger/10 px-4 py-3 text-sm"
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

function Header({ shop, id, onAction }: { shop: TenantDetail; id: string; onAction: (request: ShopActionRequest) => void }) {
    const t = useTranslations("ShopDetail");
    const tt = useTranslations("Tenants");
    const tl = useTranslations("Lifecycle");
    const th = useTranslations("Handoff");
    const invite = useSendOwnerInvite(id);
    const [editOpen, setEditOpen] = useState(false);
    const [resetOpen, setResetOpen] = useState(false);
    /** Bumped on every open so the sheet / dialog remount with fresh state (no seeding effects). */
    const [openCount, setOpenCount] = useState(0);

    const primaryDomain = (shop.domains.find((d) => d.is_primary) ?? shop.domains[0])?.domain ?? null;
    const shopUrl = primaryDomain ? `https://${primaryDomain}` : null;
    const statusAction = lifecycleActionFor(shop.status);

    return (
        <>
            <PageHeader
                title={
                    <span className="flex flex-wrap items-center gap-2">
                        {shop.name}
                        <StatusPill tone={tenantStatusTone(shop.status)}>
                            {tt(`status${cap(shop.status)}` as "statusActive")}
                        </StatusPill>
                        {shop.maintenance_mode ? (
                            <StatusPill tone="warning">
                                <span className="inline-flex items-center gap-1">
                                    <Wrench className="size-3" aria-hidden="true" />
                                    {tl("maintenancePill")}
                                </span>
                            </StatusPill>
                        ) : null}
                    </span>
                }
                description={
                    <span className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
                        <span dir="ltr" className="font-mono">
                            {primaryDomain ?? shop.slug}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{shop.plan.name}</span>
                    </span>
                }
                actions={
                    <>
                        <Button disabled={shop.status !== "active"} onClick={() => onAction({ action: "impersonate", shop })}>
                            <UserCheck className="size-4" aria-hidden="true" />
                            {t("impersonate")}
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <Button variant="outline" size="icon" aria-label={t("actions")}>
                                        <MoreHorizontal className="size-4" aria-hidden="true" />
                                    </Button>
                                }
                            />
                            <DropdownMenuContent>
                                <DropdownMenuItem
                                    variant={statusAction === "suspend" ? "danger" : "default"}
                                    onClick={() => onAction({ action: statusAction, shop })}
                                >
                                    <Power className="size-4" aria-hidden="true" />
                                    {tl(`menu_${statusAction}`)}
                                    <DropdownMenuShortcut>S</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    disabled={shop.status !== "active"}
                                    onClick={() => onAction({ action: "maintenance", shop })}
                                >
                                    <Wrench className="size-4" aria-hidden="true" />
                                    {tl("menu_maintenance")}
                                </DropdownMenuItem>
                                {shop.status !== "archived" ? (
                                    <DropdownMenuItem variant="danger" onClick={() => onAction({ action: "archive", shop })}>
                                        <Archive className="size-4" aria-hidden="true" />
                                        {tl("menu_archive")}
                                    </DropdownMenuItem>
                                ) : null}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    onClick={() => {
                                        setOpenCount((n) => n + 1);
                                        setEditOpen(true);
                                    }}
                                >
                                    <Pencil className="size-4" aria-hidden="true" />
                                    {t("editShop")}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => invite.mutate(undefined, { onSuccess: (r) => toastInvite(r.sent) })}
                                >
                                    <Mail className="size-4" aria-hidden="true" />
                                    {t("sendInvite")}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => {
                                        setOpenCount((n) => n + 1);
                                        setResetOpen(true);
                                    }}
                                >
                                    <KeyRound className="size-4" aria-hidden="true" />
                                    {t("resetCredentials")}
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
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
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </>
                }
            />
            <EditShopSheet key={`edit-${openCount}`} shop={shop} open={editOpen} onOpenChange={setEditOpen} />
            <ResetCredentialsDialog key={`reset-${openCount}`} shop={shop} open={resetOpen} onOpenChange={setResetOpen} />
        </>
    );

    function toastInvite(sent: boolean) {
        toast.add({ title: sent ? t("inviteSent") : t("inviteQueuedNoMail"), data: { tone: sent ? "success" : "warning" } });
    }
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
            <div className="flex gap-1">
                {(["7d", "30d", "90d", "12m"] as const).map((r) => (
                    <Button key={r} variant={range === r ? "default" : "outline"} size="sm" onClick={() => setRange(r)}>
                        {t(`range${r === "12m" ? "12m" : r}` as "range30d")}
                    </Button>
                ))}
            </div>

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
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {metrics.isPending || !metrics.data ? (
                        ["s1", "s2", "s3", "s4"].map((k) => <Skeleton key={k} className="h-28 rounded-lg" />)
                    ) : (
                        <>
                            <StatCard
                                label={t("revenue")}
                                countUp={{ to: metrics.data.kpis.revenue, format: (n) => formatMoney(n, currencyCode, locale) }}
                                spark={revenueSeries}
                                trend={
                                    trendPct(revenueSeries) !== null ? { value: trendPct(revenueSeries) as number } : undefined
                                }
                                tone="accent"
                            />
                            <StatCard
                                label={t("orders")}
                                countUp={{ to: metrics.data.kpis.orders, format: (n) => formatNumber(n, locale) }}
                                spark={ordersSeries}
                                trend={trendPct(ordersSeries) !== null ? { value: trendPct(ordersSeries) as number } : undefined}
                            />
                            <StatCard
                                label={t("customersNew")}
                                countUp={{ to: metrics.data.kpis.customers_new, format: (n) => formatNumber(n, locale) }}
                            />
                            <StatCard
                                label={t("storage")}
                                countUp={{ to: metrics.data.kpis.storage_bytes, format: (n) => formatBytes(n, locale) }}
                            />
                        </>
                    )}
                </div>
            )}

            <Card className="mission-panel">
                <CardContent className="pt-6">
                    {metrics.data ? <MetricsChart series={metrics.data.series} /> : <Skeleton className="h-64 w-full" />}
                </CardContent>
            </Card>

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

function DomainsTab({ id, shop }: { id: string; shop: TenantDetail }) {
    const t = useTranslations("Domains");
    const attach = useAttachDomain(id);
    const detach = useDetachDomain(id);
    const recheck = useRecheckDomain(id);
    const [domain, setDomain] = useState("");
    const [cname, setCname] = useState<string | null>(null);

    function onAttach(e: FormEvent) {
        e.preventDefault();
        attach.mutate(domain, {
            onSuccess: (res) => {
                setCname(res.cname_target ?? null);
                setDomain("");
            },
        });
    }

    return (
        <div className="flex flex-col gap-4">
            <form onSubmit={onAttach} className="flex items-end gap-2">
                <div className="flex flex-1 flex-col gap-1.5">
                    <Input dir="ltr" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder={t("placeholder")} />
                </div>
                <Button type="submit" disabled={attach.isPending || domain.length === 0}>
                    <Plus className="size-4" aria-hidden="true" />
                    {t("attach")}
                </Button>
            </form>

            {cname ? (
                <div className="mission-panel bg-muted/40 p-3 text-sm">
                    <p className="text-muted-foreground text-xs">{t("cnameHint")}</p>
                    <code className="mt-1 block font-mono text-xs" dir="ltr">
                        CNAME → {cname}
                    </code>
                </div>
            ) : null}

            {shop.domains.length === 0 ? (
                <EmptyState icon={TriangleAlert} title={t("empty")} />
            ) : (
                <div className="mission-panel overflow-hidden">
                    <Table className="console-table">
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t("domain")}</TableHead>
                                <TableHead>{t("kind")}</TableHead>
                                <TableHead>{t("tls")}</TableHead>
                                <TableHead />
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {shop.domains.map((d) => (
                                <TableRow key={d.id} className="transition-colors hover:bg-accent/40">
                                    <TableCell dir="ltr" className="font-medium font-mono">
                                        {d.domain}
                                    </TableCell>
                                    <TableCell className="text-muted-foreground text-sm">{d.kind}</TableCell>
                                    <TableCell>
                                        <StatusPill tone={tlsStatusTone(d.tls_status)}>
                                            {t(`tls${cap(d.tls_status)}` as "tlsPending")}
                                        </StatusPill>
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex justify-end gap-1">
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                aria-label={t("recheck")}
                                                onClick={() => recheck.mutate(d.id)}
                                            >
                                                <RefreshCw className="size-4" aria-hidden="true" />
                                            </Button>
                                            {!d.is_primary ? (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    aria-label={t("detach")}
                                                    onClick={() => detach.mutate(d.id)}
                                                >
                                                    <Trash2 className="size-4 text-danger" aria-hidden="true" />
                                                </Button>
                                            ) : null}
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            )}
        </div>
    );
}

function cap(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
}
