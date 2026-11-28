"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useMemo, useState } from "react";

import { Button } from "#/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { ScrollArea } from "#/components/ui/scroll-area";
import { AlertTriangle, Bell, CheckCheck, Download, MessageSquare, Package, ReceiptText, Upload } from "#/icons";
import { formatNumber, formatRelativeTime } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { getOrderExport, orderExportDownloadUrl, triggerDownload } from "#/lib/order-exports/api";
import {
    type AdminNotification,
    useMarkAllNotificationsRead,
    useMarkNotificationRead,
    useNotifications,
    useNotificationStream,
} from "#/lib/queries/notifications";
import { cn } from "#/lib/utils";
import { orderPreviewSheet } from "#/views/orders/list/order-preview-sheet-definition";

const ICONS: Record<string, ReactNode> = {
    "order.placed": <ReceiptText />,
    "product.low_stock": <AlertTriangle />,
    "import.finished": <Upload />,
    "export.finished": <Download />,
    "review.pending": <MessageSquare />,
};

/** Splits notifications into "Today" and "Earlier" by local calendar day. */
function groupByDay(items: AdminNotification[]): { key: "today" | "earlier"; items: AdminNotification[] }[] {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const today: AdminNotification[] = [];
    const earlier: AdminNotification[] = [];
    for (const item of items) {
        const at = item.created_at === null ? 0 : new Date(item.created_at).getTime();
        (at >= startOfToday.getTime() ? today : earlier).push(item);
    }
    return [
        { key: "today" as const, items: today },
        { key: "earlier" as const, items: earlier },
    ].filter((group) => group.items.length > 0);
}

/**
 * The topbar bell: the real unread count as a badge, a grouped popover list, click-through to the
 * entity (the order preview opens as a stacked sheet in place), and "mark all read". Live updates
 * arrive over the admin's Transmit channel; the list query polls as a fallback.
 */
export function NotificationBell() {
    const t = useTranslations("Notifications");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const query = useNotifications();
    const markRead = useMarkNotificationRead();
    const markAll = useMarkAllNotificationsRead();
    const orderSheet = orderPreviewSheet.useSheet();

    useNotificationStream(query.data?.meta.channel);

    const unread = query.data?.meta.unread ?? 0;
    const groups = useMemo(() => groupByDay(query.data?.data ?? []), [query.data]);

    /**
     * A finished orders export downloads straight from the bell (a fresh signed token per click);
     * when the file has expired or the run failed, the orders list is the next best place.
     */
    const downloadOrderExportOrOpenList = async (id: number) => {
        try {
            const response = await getOrderExport(id, locale);
            if (response.download_token !== null) {
                triggerDownload(orderExportDownloadUrl(id, response.download_token));
                return;
            }
        } catch {
            /** Fall through to the list. */
        }
        router.push("/orders" as never);
    };

    const openEntity = (item: AdminNotification) => {
        if (item.read_at === null) markRead.mutate({ id: item.id });
        setOpen(false);
        const id = item.entity_id;
        switch (item.entity_kind) {
            case "order":
                if (id !== null) orderSheet.openRoot(String(id));
                return;
            case "product":
                if (id !== null) router.push(`/products/${id}` as never);
                return;
            case "review":
                router.push("/products/reviews" as never);
                return;
            case "product_import":
                router.push("/products/import/history" as never);
                return;
            case "product_export":
                router.push("/products/export/history" as never);
                return;
            case "order_export":
                if (id !== null) void downloadOrderExportOrOpenList(id);
                return;
            default:
                return;
        }
    };

    const badge = unread > 99 ? "99+" : formatNumber(unread, locale);

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={(props) => (
                    <Button
                        {...props}
                        variant="outline"
                        size="icon"
                        className="relative"
                        aria-label={unread > 0 ? t("labelWithCount", { count: unread }) : t("label")}
                    >
                        <Bell className="size-4" aria-hidden="true" />
                        {unread > 0 && (
                            <span
                                aria-hidden="true"
                                className="absolute -end-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 font-semibold text-[10px] text-primary-foreground tabular-nums leading-none"
                            >
                                {badge}
                            </span>
                        )}
                    </Button>
                )}
            />
            <PopoverContent align="end" sideOffset={8} className="w-[min(24rem,calc(100vw-1.5rem))] p-0">
                <header className="flex items-center justify-between gap-2 border-border border-b px-4 py-3">
                    <div className="flex items-baseline gap-2">
                        <h2 className="font-semibold text-sm">{t("title")}</h2>
                        {unread > 0 && <span className="text-muted-foreground text-xs">{t("unread", { count: unread })}</span>}
                    </div>
                    <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1.5 px-2 text-xs"
                        disabled={unread === 0 || markAll.isPending}
                        onClick={() => markAll.mutate()}
                    >
                        <CheckCheck className="size-3.5" aria-hidden="true" />
                        {t("markAllRead")}
                    </Button>
                </header>
                {groups.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                        <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
                            <Bell className="size-5" aria-hidden="true" />
                        </span>
                        <p className="font-medium text-sm">{query.isError ? t("loadFailed") : t("emptyTitle")}</p>
                        {!query.isError && <p className="text-muted-foreground text-xs">{t("emptyBody")}</p>}
                    </div>
                ) : (
                    <ScrollArea className="max-h-[min(28rem,70dvh)]">
                        <div className="flex flex-col py-1">
                            {groups.map((group) => (
                                <section key={group.key} aria-label={t(`groups.${group.key}`)}>
                                    <div className="px-4 pt-2 pb-1 font-medium text-muted-foreground text-xs">
                                        {t(`groups.${group.key}`)}
                                    </div>
                                    <ul>
                                        {group.items.map((item) => (
                                            <li key={item.id}>
                                                <button
                                                    type="button"
                                                    onClick={() => openEntity(item)}
                                                    className={cn(
                                                        "flex w-full items-start gap-3 px-4 py-2.5 text-start outline-none transition-colors hover:bg-accent focus-visible:bg-accent",
                                                        item.read_at === null && "bg-primary/5",
                                                    )}
                                                >
                                                    <span
                                                        aria-hidden="true"
                                                        className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground [&>svg]:size-3.5"
                                                    >
                                                        {ICONS[item.type] ?? <Package />}
                                                    </span>
                                                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                                        <span className="truncate font-medium text-sm">{item.title}</span>
                                                        {item.body !== null && (
                                                            <span className="line-clamp-2 text-muted-foreground text-xs">
                                                                {item.body}
                                                            </span>
                                                        )}
                                                        {item.created_at !== null && (
                                                            <time
                                                                className="text-muted-foreground text-xs"
                                                                dateTime={item.created_at}
                                                            >
                                                                {formatRelativeTime(item.created_at, locale)}
                                                            </time>
                                                        )}
                                                    </span>
                                                    {item.read_at === null && (
                                                        <span className="mt-2 size-2 shrink-0 rounded-full bg-primary">
                                                            <span className="sr-only">{t("unreadMarker")}</span>
                                                        </span>
                                                    )}
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            ))}
                        </div>
                    </ScrollArea>
                )}
            </PopoverContent>
        </Popover>
    );
}
