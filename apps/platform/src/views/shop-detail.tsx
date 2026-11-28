"use client";

import { motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import { GrafanaEmbed } from "#/components/GrafanaEmbed";
import { MetricsChart } from "#/components/MetricsChart";
import { PageHeader } from "#/components/PageHeader";
import { Reveal } from "#/components/Reveal";
import { EditShopSheet } from "#/components/shop/EditShopSheet";
import { PlanUsageCard } from "#/components/shop/PlanUsageCard";
import { ResetCredentialsDialog } from "#/components/shop/ResetCredentialsDialog";
import { StatCard } from "#/components/StatCard";
import { StatusPill, tenantStatusTone, tlsStatusTone } from "#/components/StatusPill";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Card, CardContent } from "#/components/ui/card";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { toast } from "#/components/ui/toast";
import {
    ArrowStart,
    ChevronDown,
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
} from "#/icons";
import { formatBytes, formatMoney, formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import {
    openImpersonationTab,
    useAttachDomain,
    useDetachDomain,
    useImpersonateTenant,
    useRecheckDomain,
    useSendOwnerInvite,
    useSetTenantStatus,
    useTenant,
    useTenantMetrics,
} from "#/lib/queries";
import type { MetricsRange, TenantDetail } from "#/lib/types";
import { cn } from "#/lib/utils";

type Tab = "metrics" | "domains" | "plan";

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
    const [tab, setTab] = useState<Tab>("metrics");

    if (tenant.isPending) return <Skeleton className="h-72 w-full rounded-lg" />;
    if (tenant.isError || !tenant.data) {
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
    const shop = tenant.data;

    return (
        <Reveal>
            <Button variant="ghost" size="sm" className="mb-2" onClick={() => router.push("/tenants")}>
                <ArrowStart className="size-4" aria-hidden="true" />
                {t("back")}
            </Button>

            <Header shop={shop} id={id} />

            <div className="mt-6 flex gap-1 border-border border-b">
                {(["metrics", "domains", "plan"] as const).map((key) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => setTab(key)}
                        className={cn(
                            "relative px-3 py-2 text-sm transition-colors",
                            tab === key ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {t(key === "metrics" ? "tabMetrics" : key === "domains" ? "tabDomains" : "tabPlan")}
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
                {tab === "metrics" ? <MetricsTab id={id} currencyCode={shop.currency_code} /> : null}
                {tab === "domains" ? <DomainsTab id={id} shop={shop} /> : null}
                {tab === "plan" ? <PlanTab shop={shop} /> : null}
            </div>
        </Reveal>
    );
}

function Header({ shop, id }: { shop: TenantDetail; id: string }) {
    const t = useTranslations("ShopDetail");
    const tt = useTranslations("Tenants");
    const tc = useTranslations("Common");
    const setStatus = useSetTenantStatus();
    const impersonate = useImpersonateTenant();
    const invite = useSendOwnerInvite(id);
    const [editOpen, setEditOpen] = useState(false);
    const [resetOpen, setResetOpen] = useState(false);
    /** Bumped on every open so the sheet / dialog remount with fresh state (no seeding effects). */
    const [openCount, setOpenCount] = useState(0);
    const [statusOpen, setStatusOpen] = useState(false);

    const isActive = shop.status === "active";
    const nextStatus = isActive ? "suspended" : "active";

    return (
        <>
            <PageHeader
                title={
                    <span className="flex items-center gap-3">
                        {shop.name}
                        <StatusPill tone={tenantStatusTone(shop.status)}>
                            {tt(`status${cap(shop.status)}` as "statusActive")}
                        </StatusPill>
                    </span>
                }
                description={
                    <span dir="ltr" className="font-mono text-muted-foreground">
                        {(shop.domains.find((d) => d.is_primary) ?? shop.domains[0])?.domain ?? shop.slug} · {shop.plan.name}
                    </span>
                }
                actions={
                    <>
                        <Button
                            isLoading={impersonate.isPending}
                            onClick={() => impersonate.mutate({ id }, { onSuccess: openImpersonationTab })}
                        >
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
                                    onClick={() => {
                                        setOpenCount((n) => n + 1);
                                        setEditOpen(true);
                                    }}
                                >
                                    <Pencil className="size-4" aria-hidden="true" />
                                    {t("editShop")}
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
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
                                <DropdownMenuItem variant={isActive ? "danger" : "default"} onClick={() => setStatusOpen(true)}>
                                    <Power className="size-4" aria-hidden="true" />
                                    {isActive ? t("suspend") : t("activate")}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </>
                }
            />
            <EditShopSheet key={`edit-${openCount}`} shop={shop} open={editOpen} onOpenChange={setEditOpen} />
            <ResetCredentialsDialog key={`reset-${openCount}`} shop={shop} open={resetOpen} onOpenChange={setResetOpen} />
            <ConfirmDialog
                open={statusOpen}
                onOpenChange={setStatusOpen}
                title={isActive ? t("suspendTitle", { name: shop.name }) : t("activateTitle", { name: shop.name })}
                description={isActive ? t("suspendBody") : t("activateBody")}
                confirmLabel={isActive ? t("suspend") : t("activate")}
                cancelLabel={tc("cancel")}
                tone={isActive ? "danger" : "default"}
                onConfirm={() => setStatus.mutateAsync({ id, status: nextStatus })}
            />
        </>
    );

    function toastInvite(sent: boolean) {
        toast.add({ title: sent ? t("inviteSent") : t("inviteQueuedNoMail"), data: { tone: sent ? "success" : "warning" } });
    }
}

function MetricsTab({ id, currencyCode }: { id: string; currencyCode: string }) {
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

function PlanTab({ shop }: { shop: TenantDetail }) {
    const t = useTranslations("PlanLimits");
    const tp = useTranslations("Plans");
    return (
        <div className="flex max-w-2xl flex-col gap-4">
            <div className="flex items-center gap-3 text-sm">
                <span className="text-muted-foreground">{t("tier")}</span>
                <span className="font-medium">{shop.plan.name}</span>
                <StatusPill tone="info">{shop.plan.db_tier === "dedicated" ? tp("dedicated") : tp("shared")}</StatusPill>
            </div>
            <PlanUsageCard shop={shop} />
        </div>
    );
}

function cap(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
}
