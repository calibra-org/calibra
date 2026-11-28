"use client";

import { useLocale, useTranslations } from "next-intl";

import { lifecycleActionFor, type ShopActionRequest } from "#/components/shop/ShopActionDialogs";
import { StatusPill, tenantStatusTone } from "#/components/StatusPill";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { Archive, ArchiveRestore, Play, type LucideIcon, Pause, Power, Store, TriangleAlert, Wrench } from "#/icons";
import { formatDate, formatDateTime } from "#/lib/format";
import { useLifecycleEvents } from "#/lib/queries";
import type { LifecycleEvent, TenantDetail } from "#/lib/types";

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
 * code chip, reason, actor or "system", Jalali datetime). Subscription events join this timeline
 * with a per-source filter once subscriptions land (M3).
 */
export function LifecycleTab({ shop, onAction }: { shop: TenantDetail; onAction: (request: ShopActionRequest) => void }) {
    const t = useTranslations("Lifecycle");
    const tt = useTranslations("Tenants");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const events = useLifecycleEvents(shop.id);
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
                <h3 className="font-medium text-sm">{t("timeline")}</h3>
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
                ) : (events.data?.data ?? []).length === 0 ? (
                    <p className="text-muted-foreground text-sm">{t("timelineEmpty")}</p>
                ) : (
                    <ol className="relative flex flex-col gap-3 border-border border-s ps-5">
                        {(events.data?.data ?? []).map((event) => (
                            <TimelineItem key={event.id} event={event} />
                        ))}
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
