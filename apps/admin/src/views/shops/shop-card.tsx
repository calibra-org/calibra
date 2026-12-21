"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState, useTransition } from "react";

import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { Copy, ExternalLink, LogOut, MoreHorizontal, RotateCcw, Star, Truck } from "#/icons";
import { leaveShopAction } from "#/lib/account-actions";
import { chooseShopAction } from "#/lib/auth-actions";
import { formatNumber, formatRelativeTime } from "#/lib/format";
import { crossShopHref, useAccountRouter } from "#/lib/i18n/navigation";
import type { StaffShopMetrics, StaffShopSummary } from "#/lib/queries/shops-summary";
import { routes } from "#/lib/routes";
import { cn } from "#/lib/utils";

import { compactMoney, monogram, type ShopEntry, shopBilling, type ShopLiveStatus, shopLiveStatus } from "./shop-summary";

/** Refusals of `POST team/leave` with their own sentence; anything else reads as "didn't work". */
const LEAVE_ERRORS: ReadonlySet<string> = new Set(["E_LAST_OWNER", "E_TOO_MANY_REQUESTS"]);

const LIVE_TONE: Record<ShopLiveStatus, StatusTone> = {
    live: "success",
    maintenance: "warning",
    suspended: "danger",
    archived: "neutral",
};

export interface ShopCardProps {
    entry: ShopEntry;
    /** The summary request is in flight (numbers show skeletons). */
    loading: boolean;
    /** The summary request failed (numbers show a retry). */
    failed: boolean;
    onRetry: () => void;
    days: number;
    lastUsed: boolean;
    onLeft: () => void;
}

/**
 * One shop on the shop list: brand tile, name and storefront address, role, live and billing state,
 * the 30-day sales trend and today's orders, the work waiting in the shop, the team's last activity,
 * and the ways in (dashboard, storefront; leave in the menu). Opening the dashboard, or a link to its
 * queue, writes the last-shop hint first and then does a full navigation (`docs/multi-workspace.md`
 * §2.1.2).
 */
export function ShopCard({ entry, loading, failed, onRetry, days, lastUsed, onLeft }: ShopCardProps) {
    const t = useTranslations("Shops");
    const roles = useTranslations("Roles");
    const locale = useLocale() as Locale;
    const [pending, startOpen] = useTransition();
    const [leaving, setLeaving] = useState(false);
    const { membership, summary } = entry;
    const { shop } = membership;
    const status = shopLiveStatus(entry);
    const available = status !== "suspended" && status !== "archived";
    const billing = shopBilling(summary);

    const open = (path: string = routes.dashboard.generate()) =>
        startOpen(async () => {
            const { ok } = await chooseShopAction(shop.slug);
            if (!ok) {
                toast.add({ title: t("openFailed"), timeout: 4000, data: { tone: "error" } });
                return;
            }
            window.location.assign(crossShopHref(shop.slug, path, locale));
        });

    const copyAddress = () => {
        if (!summary) return;
        void navigator.clipboard?.writeText(summary.storefront_url);
        toast.add({ title: t("copied"), timeout: 2000, data: { tone: "success" } });
    };

    return (
        <li
            className={cn(
                "flex min-w-0 flex-col rounded-lg border bg-card",
                lastUsed ? "border-border-strong" : "border-border",
                !available && "opacity-80",
            )}
            aria-busy={pending || undefined}
        >
            <div className="flex items-start gap-3 p-4 pb-3">
                <ShopMark name={summary?.brand.name ?? shop.name} logo={shop.logo} brand={summary?.brand} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex min-w-0 items-center gap-2">
                        <h3 className="truncate font-semibold text-body text-foreground-heading" title={shop.name}>
                            {shop.name}
                        </h3>
                        {lastUsed && (
                            <span className="inline-flex h-5 shrink-0 items-center rounded-sm bg-secondary px-1.5 text-meta text-muted-foreground">
                                {t("lastUsed")}
                            </span>
                        )}
                    </div>
                    {summary ? (
                        <a
                            href={summary.storefront_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-w-0 items-center gap-1 self-start text-meta text-muted-foreground hover:text-link"
                            aria-label={t("viewStoreLabel", { address: summary.address })}
                        >
                            <bdi dir="ltr" className="truncate">
                                {summary.address}
                            </bdi>
                            <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                        </a>
                    ) : (
                        <bdi dir="ltr" className="self-start text-meta text-muted-foreground">
                            {shop.slug}
                        </bdi>
                    )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    <span className="inline-flex h-5 items-center rounded-sm bg-secondary px-1.5 text-meta text-muted-foreground">
                        {roles(membership.role)}
                    </span>
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={(props) => (
                                <IconButton {...props} size="sm" aria-label={t("moreActions", { name: shop.name })}>
                                    <MoreHorizontal />
                                </IconButton>
                            )}
                        />
                        <DropdownMenuContent align="end">
                            {summary && (
                                <>
                                    <DropdownMenuItem
                                        // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- the menu item renders its icon and label inside this anchor
                                        render={<a href={summary.storefront_url} target="_blank" rel="noreferrer" />}
                                    >
                                        <ExternalLink aria-hidden="true" />
                                        {t("viewStore")}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={copyAddress}>
                                        <Copy aria-hidden="true" />
                                        {t("copyAddress")}
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                </>
                            )}
                            <DropdownMenuItem variant="danger" onClick={() => setLeaving(true)}>
                                <LogOut aria-hidden="true" />
                                {t("leave.confirm")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 px-4">
                <StatusBadge tone={LIVE_TONE[status]}>{t(`status.${status}`)}</StatusBadge>
                {billing && (
                    <StatusBadge tone={billing.kind === "trial" ? "info" : "warning"}>
                        {billing.kind === "trial" ? t("billing.trial", { days: billing.daysLeft }) : t(`billing.${billing.kind}`)}
                    </StatusBadge>
                )}
                {summary?.plan && (
                    <span className="inline-flex h-5 items-center rounded-sm bg-secondary px-1.5 text-meta text-muted-foreground">
                        {t("plan", { name: summary.plan.name })}
                    </span>
                )}
            </div>

            <div className="mx-4 mt-3 rounded-md bg-inset p-3">
                <Numbers
                    summary={summary}
                    loading={loading}
                    failed={failed}
                    onRetry={onRetry}
                    days={days}
                    available={available}
                />
            </div>

            {available && summary?.metrics && <Attention metrics={summary.metrics} onOpen={open} disabled={pending} />}

            <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-border-subtle border-t px-4 py-3">
                <span className="min-w-0 truncate text-faint text-meta">
                    {summary?.last_activity_at
                        ? t("activity", { time: formatRelativeTime(summary.last_activity_at, locale) })
                        : summary
                          ? t("noActivity")
                          : null}
                </span>
                {available ? (
                    <div className="flex shrink-0 items-center gap-2">
                        {summary && (
                            <Button
                                size="sm"
                                variant="ghost"
                                // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- the Button renders its label inside this anchor
                                render={<a href={summary.storefront_url} target="_blank" rel="noreferrer" />}
                            >
                                {t("viewStore")}
                            </Button>
                        )}
                        <Button size="sm" onClick={() => open()} isLoading={pending} disabled={pending}>
                            {t("open")}
                        </Button>
                    </div>
                ) : (
                    <span className="text-meta text-muted-foreground">{t("unavailable")}</span>
                )}
            </div>

            <LeaveDialog open={leaving} onOpenChange={setLeaving} slug={shop.slug} name={shop.name} onLeft={onLeft} />
        </li>
    );
}

/** The shop's logo, else its brand colour with the first letter of its storefront name. */
function ShopMark({ name, logo, brand }: { name: string; logo: string | null; brand: StaffShopSummary["brand"] | undefined }) {
    if (logo) {
        return (
            // oxlint-disable-next-line nextjs/no-img-element -- the shop's own logo from the media bucket; next/image remote patterns differ per environment
            <img src={logo} alt="" className="size-11 shrink-0 rounded-lg border border-border bg-card object-contain p-1" />
        );
    }
    const branded = brand?.accent && brand.accent_foreground;
    return (
        <span
            aria-hidden="true"
            className={cn(
                "grid size-11 shrink-0 place-items-center rounded-lg font-semibold text-heading",
                !branded && "bg-muted text-muted-foreground",
            )}
            style={branded ? { backgroundColor: brand.accent!, color: brand.accent_foreground! } : undefined}
        >
            {monogram(name)}
        </span>
    );
}

function Numbers({
    summary,
    loading,
    failed,
    onRetry,
    days,
    available,
}: {
    summary: StaffShopSummary | undefined;
    loading: boolean;
    failed: boolean;
    onRetry: () => void;
    days: number;
    available: boolean;
}) {
    const t = useTranslations("Shops.metrics");
    const locale = useLocale() as Locale;
    if (!available) return <p className="py-3 text-center text-meta text-muted-foreground">{t("suspended")}</p>;
    if (failed && !summary) {
        return (
            <div className="flex items-center justify-between gap-3 py-2">
                <p className="text-meta text-muted-foreground">{t("failed")}</p>
                <Button size="xs" variant="ghost" onClick={onRetry}>
                    <RotateCcw aria-hidden="true" />
                    {t("retry")}
                </Button>
            </div>
        );
    }
    const metrics = summary?.metrics ?? null;
    const pendingNumbers = loading && !summary;
    const money = (value: number | null | undefined) =>
        value === null || value === undefined || !summary ? null : compactMoney(value, summary.currency, locale);
    const count = (value: number | null | undefined) =>
        value === null || value === undefined ? null : formatNumber(value, locale);

    return (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <Stat
                label={t("sales", { days })}
                value={money(metrics?.revenue_30d)}
                loading={pendingNumbers}
                className="col-span-2 sm:col-span-1"
            >
                {pendingNumbers ? (
                    <Skeleton className="h-6 w-full" />
                ) : (
                    metrics?.revenue_series && <SalesBars values={metrics.revenue_series} label={t("salesTrend", { days })} />
                )}
            </Stat>
            <Stat label={t("orders", { days })} value={count(metrics?.orders_30d)} loading={pendingNumbers} />
            <Stat
                label={t("today")}
                value={
                    metrics?.orders_today === null || metrics?.orders_today === undefined
                        ? null
                        : t("todayValue", { count: metrics.orders_today })
                }
                loading={pendingNumbers}
            >
                {metrics?.revenue_today !== null && metrics?.revenue_today !== undefined && metrics.revenue_today > 0 && (
                    <span className="truncate text-faint text-meta tabular-nums">{money(metrics.revenue_today)}</span>
                )}
            </Stat>
        </div>
    );
}

function Stat({
    label,
    value,
    loading,
    className,
    children,
}: {
    label: string;
    value: string | null;
    loading: boolean;
    className?: string;
    children?: ReactNode;
}) {
    const t = useTranslations("Shops.metrics");
    return (
        <div className={cn("flex min-w-0 flex-col gap-1", className)}>
            <span className="truncate font-medium text-meta text-muted-foreground" title={label}>
                {label}
            </span>
            {loading ? (
                <Skeleton className="h-6 w-20" />
            ) : value === null ? (
                <span className="text-heading text-faint" title={t("hidden")}>
                    —<span className="sr-only">{t("hidden")}</span>
                </span>
            ) : (
                <span className="truncate font-semibold text-foreground-heading text-heading tabular-nums" title={value}>
                    {value}
                </span>
            )}
            {children}
        </div>
    );
}

/** Daily paid revenue as hairline bars (the brand series, §2.6); an empty day keeps a 1px stub. */
function SalesBars({ values, label }: { values: number[]; label: string }) {
    const max = Math.max(...values, 0);
    return (
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a chart drawn from spans; one accessible name stands for the whole series
        <div role="img" aria-label={label} className="flex h-6 items-end gap-px" dir="ltr">
            {values.map((value, index) => (
                <span
                    // oxlint-disable-next-line react/no-array-index-key -- one bar per day of a fixed window; the day index is the identity
                    key={index}
                    className={cn("min-w-0 flex-1 rounded-t-[1px]", value > 0 ? "bg-chart-1" : "bg-border")}
                    style={{ height: max > 0 && value > 0 ? `${Math.max(12, (value / max) * 100)}%` : "1px" }}
                />
            ))}
        </div>
    );
}

/** The work waiting in the shop, each a way straight to its list; all clear says so. */
function Attention({
    metrics,
    onOpen,
    disabled,
}: {
    metrics: StaffShopMetrics;
    onOpen: (path: string) => void;
    disabled: boolean;
}) {
    const t = useTranslations("Shops.attention");
    const awaiting = metrics.awaiting_shipment ?? 0;
    const overdue = metrics.overdue ?? 0;
    const reviews = metrics.pending_reviews ?? 0;
    const returns = metrics.open_returns ?? 0;
    const items: Array<{ key: string; icon: typeof Truck; text: string; path: string; warn?: boolean }> = [];
    if (awaiting > 0) {
        items.push({
            key: "awaiting",
            icon: Truck,
            text: overdue > 0 ? t("overdue", { count: overdue }) : t("awaiting", { count: awaiting }),
            warn: overdue > 0,
            path: routes.orders.list.generate(undefined, { filter: [{ field: "status", op: "eq", value: "processing" }] }),
        });
    }
    if (reviews > 0) {
        items.push({
            key: "reviews",
            icon: Star,
            text: t("reviews", { count: reviews }),
            path: routes.products.reviews.generate(undefined, { filter: [{ field: "status", op: "eq", value: "pending" }] }),
        });
    }
    if (returns > 0) {
        items.push({
            key: "returns",
            icon: RotateCcw,
            text: t("returns", { count: returns }),
            path: routes.returns.list.generate(undefined, { filter: [{ field: "status", op: "eq", value: "requested" }] }),
        });
    }
    if (items.length === 0) {
        return <p className="px-4 pt-3 text-meta text-muted-foreground">{t("allClear")}</p>;
    }
    return (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 px-4 pt-3">
            {items.map(({ key, icon: Icon, text, path, warn }) => (
                <li key={key}>
                    <button
                        type="button"
                        onClick={() => onOpen(path)}
                        disabled={disabled}
                        className={cn(
                            "inline-flex items-center gap-1.5 rounded-sm text-meta outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
                            warn ? "text-warning" : "text-foreground",
                        )}
                    >
                        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                        {text}
                    </button>
                </li>
            ))}
        </ul>
    );
}

/**
 * "Leave" (`docs/multi-workspace.md` §4.2: anyone may leave unless they are the last owner). The
 * shop list is the one place every member reaches, staff included: the team settings page is
 * admin-only. The API holds the last-owner rule; its refusal comes back as a toast.
 */
function LeaveDialog({
    open,
    onOpenChange,
    slug,
    name,
    onLeft,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    slug: string;
    name: string;
    onLeft: () => void;
}) {
    const t = useTranslations("Shops.leave");
    const locale = useLocale();
    const router = useAccountRouter();
    const leave = async () => {
        const result = await leaveShopAction(slug, locale);
        if (!result.ok) {
            const code = result.error ?? "failed";
            toast.add({ title: t(`errors.${LEAVE_ERRORS.has(code) ? code : "failed"}`), timeout: 4000, data: { tone: "error" } });
            throw new Error(code);
        }
        onLeft();
        toast.add({ title: t("done", { name }), timeout: 2500, data: { tone: "success" } });
        router.refresh();
    };
    return (
        <ConfirmDialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("confirmTitle", { name })}
            description={t("confirmBody")}
            confirmLabel={t("confirm")}
            cancelLabel={t("cancel")}
            tone="danger"
            onConfirm={leave}
        />
    );
}
