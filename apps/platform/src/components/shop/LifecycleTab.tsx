"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { lifecycleActionFor, type ShopActionRequest } from "#/components/shop/ShopActionDialogs";
import { StatusPill, tenantStatusTone } from "#/components/StatusPill";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import {
    Archive,
    ArchiveRestore,
    Calendar,
    type LucideIcon,
    Pause,
    Play,
    Power,
    Receipt,
    RotateCcw,
    Store,
    TriangleAlert,
    Wrench,
    X,
} from "#/icons";
import { formatDate, formatDateTime } from "#/lib/format";
import { useLifecycleEvents, useSubscription } from "#/lib/queries";
import type { LifecycleEvent, SubscriptionEvent, TenantDetail } from "#/lib/types";
import { cn } from "#/lib/utils";

const SUB_ICON: Record<string, LucideIcon> = {
    created: Receipt,
    canceled: X,
    reactivated: RotateCcw,
    trial_extended: Calendar,
    period_renewed: Calendar,
};

const SOURCES = ["all", "lifecycle", "subscription"] as const;
type Source = (typeof SOURCES)[number];

type TimelineEntry =
    | { source: "lifecycle"; at: string; event: LifecycleEvent }
    | { source: "subscription"; at: string; event: SubscriptionEvent };

const KIND_ICON: Record<string, LucideIcon> = {
    provisioned: Store,
    suspended: Pause,
    restored: Play,
    archived: Archive,
    unarchived: ArchiveRestore,
    maintenance_on: Wrench,
    maintenance_off: Wrench,
    flagged_for_suspension: TriangleAlert,
    flag_cleared: Power,
};

/**
 * Lifecycle tab (§6.4.5): a state card (status, since, last reason, maintenance) with the transitions
 * valid from the current status, and the timeline of lifecycle events (icon, Persian label, reason
 * code chip, reason, actor or "system", Jalali datetime), merged with the subscription history (the
 * latest 20 subscription events) behind a per-source filter.
 */
export function LifecycleTab({ shop, onAction }: { shop: TenantDetail; onAction: (request: ShopActionRequest) => void }) {
    const t = useTranslations("Lifecycle");
    const tt = useTranslations("Tenants");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const events = useLifecycleEvents(shop.id);
    const subscription = useSubscription(shop.id);
    const [source, setSource] = useState<Source>("all");
    const entries: TimelineEntry[] = [
        ...(source === "subscription"
            ? []
            : (events.data?.data ?? []).map((event) => ({ source: "lifecycle" as const, at: event.occurred_at, event }))),
        ...(source === "lifecycle"
            ? []
            : (subscription.data?.events ?? []).map((event) => ({
                  source: "subscription" as const,
                  at: event.occurred_at,
                  event,
              }))),
    ].sort((a, b) => b.at.localeCompare(a.at));
    const since = shop.status === "suspended" ? shop.suspended_at : shop.status === "archived" ? shop.archived_at : null;
    const primary = lifecycleActionFor(shop.status);

    return (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
            <section className="mission-panel flex h-fit flex-col gap-4 p-4">
                <div className="flex flex-col gap-1">
                    <span className="text-muted-foreground text-xs">{t("currentStatus")}</span>
                    <span className="flex items-center gap-2">
                        <StatusPill tone={tenantStatusTone(shop.status)}>
                            {tt(`status${shop.status.charAt(0).toUpperCase()}${shop.status.slice(1)}` as "statusActive")}
                        </StatusPill>
                        {since ? (
                            <span className="text-muted-foreground text-xs">
                                {t("since", { date: formatDate(since, locale) })}
                            </span>
                        ) : null}
                    </span>
                </div>
                {shop.status_reason ? (
                    <div className="flex flex-col gap-1">
                        <span className="text-muted-foreground text-xs">{t("lastReason")}</span>
                        <p className="text-sm">{shop.status_reason}</p>
                    </div>
                ) : null}
                <div className="flex flex-col gap-1">
                    <span className="text-muted-foreground text-xs">{t("maintenance")}</span>
                    {shop.maintenance_mode ? (
                        <div className="flex flex-col gap-0.5 text-sm">
                            <span className="w-fit">
                                <StatusPill tone="warning">{t("maintenancePill")}</StatusPill>
                            </span>
                            {shop.maintenance_message ? <p className="mt-1">{shop.maintenance_message}</p> : null}
                            {shop.maintenance_until ? (
                                <p className="text-muted-foreground text-xs">
                                    {t("maintenanceUntilLabel", { date: formatDateTime(shop.maintenance_until, locale) })}
                                </p>
                            ) : null}
                        </div>
                    ) : (
                        <span className="text-sm">{t("maintenanceOffState")}</span>
                    )}
                </div>
                <div className="flex flex-wrap gap-2 border-border border-t pt-3">
                    <Button
                        size="sm"
                        tone={primary === "suspend" ? "danger" : undefined}
                        variant={primary === "suspend" ? "outline" : "default"}
                        onClick={() => onAction({ action: primary, shop })}
                    >
                        {t(`menu_${primary}`)}
                    </Button>
                    {shop.status === "active" ? (
                        <Button size="sm" variant="outline" onClick={() => onAction({ action: "maintenance", shop })}>
                            {t("menu_maintenance")}
                        </Button>
                    ) : null}
                    {shop.status !== "archived" ? (
                        <Button size="sm" variant="ghost" tone="danger" onClick={() => onAction({ action: "archive", shop })}>
                            {t("menu_archive")}
                        </Button>
                    ) : null}
                </div>
            </section>

            <section className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-medium text-sm">{t("timeline")}</h3>
                    <fieldset className="flex gap-1">
                        <legend className="sr-only">{t("sourceFilter")}</legend>
                        {SOURCES.map((key) => (
                            <button
                                key={key}
                                type="button"
                                aria-pressed={source === key}
                                onClick={() => setSource(key)}
                                className={cn(
                                    "rounded-full px-2.5 py-0.5 text-xs ring-1 ring-border ring-inset",
                                    source === key ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {t(`source_${key}`)}
                            </button>
                        ))}
                    </fieldset>
                </div>
                {events.isError ? (
                    <EmptyState
                        icon={TriangleAlert}
                        title={tc("errorTitle")}
                        action={
                            <Button variant="outline" onClick={() => events.refetch()}>
                                {tc("retry")}
                            </Button>
                        }
                    />
                ) : events.isPending ? (
                    ["e1", "e2", "e3"].map((k) => <Skeleton key={k} className="h-14 w-full rounded-lg" />)
                ) : entries.length === 0 ? (
                    <p className="text-muted-foreground text-sm">{t("timelineEmpty")}</p>
                ) : (
                    <ol className="relative flex flex-col gap-3 border-border border-s ps-5">
                        {entries.map((entry) =>
                            entry.source === "lifecycle" ? (
                                <TimelineItem key={`l-${entry.event.id}`} event={entry.event} />
                            ) : (
                                <SubscriptionItem key={`s-${entry.event.id}`} event={entry.event} />
                            ),
                        )}
                    </ol>
                )}
            </section>
        </div>
    );
}

function TimelineItem({ event }: { event: LifecycleEvent }) {
    const t = useTranslations("Lifecycle");
    const locale = useLocale();
    const Icon = KIND_ICON[event.kind] ?? Power;
    return (
        <li className="relative">
            <span className="absolute -start-[1.95rem] top-0.5 grid size-6 place-items-center rounded-full border border-border bg-card">
                <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </span>
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{t(`kind_${event.kind}`)}</span>
                {event.reason_code ? (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-xs">{t(`code_${event.reason_code}`)}</span>
                ) : null}
                <span className="ms-auto text-muted-foreground text-xs">{formatDateTime(event.occurred_at, locale)}</span>
            </div>
            {event.reason ? <p className="mt-0.5 text-sm">{event.reason}</p> : null}
            <p className="mt-0.5 text-muted-foreground text-xs">{event.actor ? event.actor.name : t("system")}</p>
        </li>
    );
}

function SubscriptionItem({ event }: { event: SubscriptionEvent }) {
    const t = useTranslations("Lifecycle");
    const locale = useLocale();
    const Icon = SUB_ICON[event.kind] ?? Receipt;
    return (
        <li className="relative">
            <span className="absolute -start-[1.95rem] top-0.5 grid size-6 place-items-center rounded-full border border-border bg-card">
                <Icon className="size-3.5 text-info" aria-hidden="true" />
            </span>
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{t(`sub_${event.kind}`)}</span>
                <span className="rounded bg-info/12 px-1.5 py-0.5 text-info text-xs">{t("source_subscription")}</span>
                <span className="ms-auto text-muted-foreground text-xs">{formatDateTime(event.occurred_at, locale)}</span>
            </div>
            {event.note ? (
                <p className="mt-0.5 text-sm">{t.has(`note_${event.note}`) ? t(`note_${event.note}`) : event.note}</p>
            ) : null}
            <p className="mt-0.5 text-muted-foreground text-xs">{event.actor ? event.actor.name : t("system")}</p>
        </li>
    );
}
