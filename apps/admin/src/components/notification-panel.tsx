"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type MouseEvent, type ReactNode, useMemo } from "react";

import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { ScrollArea } from "#/components/ui/scroll-area";
import { Spinner } from "#/components/ui/spinner";
import {
    AlertTriangle,
    Bell,
    CheckCheck,
    CheckCircle2,
    Download,
    KeyRound,
    MessageSquare,
    Package,
    ReceiptText,
    RotateCcw,
    ShieldCheck,
    Sparkles,
    Upload,
    XCircle,
} from "#/icons";
import { formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { downloadOrderExport } from "#/lib/order-exports/api";
import {
    type AdminNotification,
    useMarkAllNotificationsRead,
    useMarkNotificationRead,
    type useNotifications,
} from "#/lib/queries/notifications";
import { routes } from "#/lib/routes";
import { cn } from "#/lib/utils";
import { orderPreviewSheet } from "#/views/orders/list/order-preview-sheet-definition";

import { NOTIFICATION_ROW_ATTR, NOTIFICATIONS_LIST_MAX_HEIGHT, NotificationSkeleton } from "./notification-panel-frame";

const ICONS: Record<string, ReactNode> = {
    "order.placed": <ReceiptText />,
    "sales_invoice.paid": <CheckCircle2 />,
    "sales_invoice.stock_blocked": <AlertTriangle />,
    "product.low_stock": <AlertTriangle />,
    "import.finished": <Upload />,
    "export.finished": <Download />,
    "review.pending": <MessageSquare />,
    "return.requested": <RotateCcw />,
    "ai.connected": <Sparkles />,
    "ai.approval_requested": <ShieldCheck />,
    "ai.approval_decided": <ShieldCheck />,
    "ai.connection_revoked": <XCircle />,
    "ai.personal_token_created": <KeyRound />,
    "ai.budget_hit": <AlertTriangle />,
    "support.replied": <MessageSquare />,
    "support.awaiting_you": <AlertTriangle />,
    "support.solved": <CheckCheck />,
    "support.incident_update": <AlertTriangle />,
    "support.feature_shipped": <Sparkles />,
};

/** The glyph for a notification type (a parcel for a type this build does not know yet). */
export function notificationIcon(type: string): ReactNode {
    return ICONS[type] ?? <Package />;
}

type GlyphTone = "success" | "warning" | "danger" | "neutral";

/** What a notification reports, in colour: a good outcome, something to look at, something lost. */
const TONES: Partial<Record<string, GlyphTone>> = {
    "sales_invoice.paid": "success",
    "support.solved": "success",
    "support.feature_shipped": "success",
    "ai.connected": "success",
    "sales_invoice.stock_blocked": "warning",
    "product.low_stock": "warning",
    "support.awaiting_you": "warning",
    "support.incident_update": "warning",
    "ai.budget_hit": "warning",
    "ai.approval_requested": "warning",
    "ai.connection_revoked": "danger",
};

const TONE_CLASS: Record<GlyphTone, string> = {
    success: "text-success",
    warning: "text-warning",
    danger: "text-danger",
    neutral: "text-muted-foreground",
};

/**
 * A notification's glyph in a white hairline disc. The disc is the card colour on every row, so it
 * reads the same on a plain row and on an unread row's violet tint (a grey fill fought the tint);
 * the glyph's colour carries the meaning.
 */
export function NotificationGlyph({ type, className }: { type: string; className?: string }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "grid size-7 shrink-0 place-items-center rounded-full border border-border bg-card [&>svg]:size-3.5",
                TONE_CLASS[TONES[type] ?? "neutral"],
                className,
            )}
        >
            {notificationIcon(type)}
        </span>
    );
}

/** An AI plan's handle (`mpl_…`): the approval page's id, carried in the notification's `params.plan`. */
const PLAN_HANDLE_RE = /^mpl_[A-Za-z0-9_-]+$/;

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
 * Where an AI notification opens (`docs/mcp.md` §3.4): a plan opens its approval when the
 * notification names the plan's `mpl_` handle in `params.plan` (the row's numeric `entity_id` is not
 * the page's id), else the approvals list; a budget hit opens the AI policy (where the budgets are
 * set); a connection or a token opens the AI page.
 */
function aiHref(item: AdminNotification): string | null {
    if (item.entity_kind === "ai_plan" || item.type === "ai.approval_requested" || item.type === "ai.approval_decided") {
        const plan = item.params.plan;
        return typeof plan === "string" && PLAN_HANDLE_RE.test(plan)
            ? routes.ai.approval.generate({ id: plan })
            : routes.ai.approvals.generate();
    }
    /** A budget hit bells the owners, who set the budgets on the policy page (§7.4, §7.8). */
    if (item.type === "ai.budget_hit") return routes.ai.policy.generate();
    if (item.entity_kind === "ai_grant" || item.type.startsWith("ai.")) {
        return item.type === "ai.personal_token_created"
            ? routes.ai.connections.generate(undefined, { tab: "tokens" })
            : routes.ai.connections.generate();
    }
    return null;
}

/** The page a notification opens, or `null` when it is an action (a download) or has no target. */
export function entityHref(item: AdminNotification): string | null {
    const ai = aiHref(item);
    if (ai !== null) return ai;
    const id = item.entity_id;
    switch (item.entity_kind) {
        case "order":
            return id === null ? routes.orders.list.generate() : routes.orders.detail.generate({ id });
        case "sales_invoice":
            return id === null ? routes.salesInvoices.list.generate() : routes.salesInvoices.detail.generate({ id });
        case "product":
            return id === null ? routes.products.list.generate() : routes.products.detail.generate({ id });
        case "review":
            return routes.products.reviews.generate();
        case "return":
            return id === null ? routes.returns.list.generate() : routes.returns.detail.generate({ id });
        case "product_import":
            return routes.products.importHistory.generate();
        case "product_export":
            return routes.products.exportHistory.generate();
        /** Raayti Support (`docs/support.md` §5): a ticket opens its thread; an incident the tickets list. */
        case "support_ticket":
            return id === null ? routes.support.list.generate() : routes.support.detail.generate({ id });
        case "support_incident":
            return routes.support.list.generate();
        default:
            return null;
    }
}

/** A click the browser should handle itself (new tab / window), not the in-place preview. */
function isModifiedClick(event: MouseEvent): boolean {
    return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

/**
 * What the bell's popover holds: a grouped, paged list, each row a link to its entity (an order opens
 * its preview as a stacked sheet in place; a modified click opens the order page), and "mark all
 * read". Its own module, loaded with the first intent to open the bell: every page of the panel
 * carries the bell, few visits open it.
 */
export function NotificationPanel({ query, onClose }: { query: ReturnType<typeof useNotifications>; onClose: () => void }) {
    const t = useTranslations("Notifications");
    const reasons = useTranslations("Common.reasons");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const markRead = useMarkNotificationRead();
    const markAll = useMarkAllNotificationsRead();
    const orderSheet = orderPreviewSheet.useSheet();

    const unread = query.unread;
    const groups = useMemo(() => groupByDay(query.items), [query.items]);

    /**
     * A finished orders export downloads straight from the bell (a fresh signed token per click);
     * when the file has expired or the run failed, the orders list is the next best place.
     */
    const downloadOrderExportOrOpenList = async (id: number) => {
        if (await downloadOrderExport(id, locale)) return;
        router.push(routes.orders.list.generate() as never);
    };

    const markSeen = (item: AdminNotification) => {
        if (item.read_at === null) markRead.mutate({ id: item.id });
    };

    /** A link row: mark it read and close; an order opens its preview in place on a plain click. */
    const onLinkClick = (event: MouseEvent<HTMLAnchorElement>, item: AdminNotification) => {
        markSeen(item);
        if (isModifiedClick(event)) return;
        onClose();
        if (item.entity_kind === "order" && item.entity_id !== null) {
            event.preventDefault();
            orderSheet.open({ id: Number(item.entity_id) });
        }
    };

    /** A button row: no page to open (a download, or nothing to link to). */
    const onActionClick = (item: AdminNotification) => {
        markSeen(item);
        onClose();
        if (item.entity_kind === "order_export" && item.entity_id !== null) void downloadOrderExportOrOpenList(item.entity_id);
    };

    return (
        <div className="flex min-h-0 flex-col">
            <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-border border-b px-4">
                <div className="flex min-w-0 items-baseline gap-2">
                    <h2 className="font-semibold text-ui">{t("title")}</h2>
                    {unread > 0 && (
                        <span className="truncate text-muted-foreground text-meta tabular-nums">
                            {t("unread", { count: formatNumber(unread, locale) })}
                        </span>
                    )}
                </div>
                <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 shrink-0 gap-1.5 px-2 text-meta"
                    disabled={markAll.isPending}
                    disabledReason={unread === 0 ? reasons("noUnread") : undefined}
                    onClick={() => markAll.mutate()}
                >
                    {markAll.isPending ? (
                        <Spinner className="size-3.5" aria-hidden="true" />
                    ) : (
                        <CheckCheck className="size-3.5" aria-hidden="true" />
                    )}
                    {t("markAllRead")}
                </Button>
            </header>
            {query.isPending ? (
                <NotificationSkeleton />
            ) : groups.length === 0 ? (
                query.isError ? (
                    <EmptyState
                        size="inline"
                        icon={Bell}
                        title={t("loadFailed")}
                        action={
                            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                                {t("retry")}
                            </Button>
                        }
                        className="px-6 py-10"
                    />
                ) : (
                    <EmptyState
                        intent="all-clear"
                        illustration="notifications"
                        title={t("emptyTitle")}
                        description={t("emptyBody")}
                        className="px-6"
                    />
                )
            ) : (
                <ScrollArea className={cn("min-h-0", NOTIFICATIONS_LIST_MAX_HEIGHT)}>
                    {groups.map((group) => (
                        <section key={group.key} aria-labelledby={`notifications-${group.key}`}>
                            <h3
                                id={`notifications-${group.key}`}
                                className="sticky top-0 z-10 border-border border-b bg-popover px-4 py-1.5 font-medium text-muted-foreground text-meta"
                            >
                                {t(`groups.${group.key}`)}
                            </h3>
                            <ul className="divide-y divide-border-subtle">
                                {group.items.map((item) => (
                                    <li key={item.id}>
                                        <NotificationRow
                                            item={item}
                                            locale={locale}
                                            unreadLabel={t("unreadMarker")}
                                            onLinkClick={onLinkClick}
                                            onActionClick={onActionClick}
                                        />
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                    {query.hasNextPage && (
                        <div className="border-border border-t p-2">
                            <Button
                                variant="ghost"
                                size="sm"
                                className="w-full gap-2 text-meta"
                                disabled={query.isFetchingNextPage}
                                onClick={() => void query.fetchNextPage()}
                            >
                                {query.isFetchingNextPage && <Spinner className="size-3.5" aria-hidden="true" />}
                                {query.isFetchingNextPage ? t("loadingMore") : t("loadMore")}
                            </Button>
                        </div>
                    )}
                </ScrollArea>
            )}
            <footer className="shrink-0 border-border border-t p-1.5">
                <Link
                    href={routes.notifications.generate() as never}
                    onClick={() => onClose()}
                    className="flex h-8 w-full items-center justify-center rounded-md font-medium text-link text-meta outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                    data-testid="notifications-view-all"
                >
                    {t("viewAll")}
                </Link>
            </footer>
        </div>
    );
}

interface NotificationRowProps {
    item: AdminNotification;
    locale: Locale;
    unreadLabel: string;
    onLinkClick: (event: MouseEvent<HTMLAnchorElement>, item: AdminNotification) => void;
    onActionClick: (item: AdminNotification) => void;
}

/**
 * One notification: a real link to its entity (so it can be opened in a new tab and announces as a
 * link), or a button for an action such as a download. The unread dot sits in a fixed gutter on the
 * inline-start edge, level with the title, so it lines up the same way in RTL and LTR.
 */
function NotificationRow({ item, locale, unreadLabel, onLinkClick, onActionClick }: NotificationRowProps) {
    const unread = item.read_at === null;
    const href = entityHref(item);
    const className = cn(
        "relative flex w-full items-start gap-3 py-2.5 ps-6 pe-4 text-start outline-none transition-colors",
        "hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        unread && "bg-unread",
    );
    const content = (
        <>
            {unread && <span aria-hidden="true" className="absolute start-2.5 top-4 size-1.5 rounded-full bg-unread-dot" />}
            <NotificationGlyph type={item.type} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={cn("truncate text-ui", unread ? "font-semibold" : "font-medium")}>
                    {unread && <span className="sr-only">{`${unreadLabel}: `}</span>}
                    {item.title}
                </span>
                {item.body !== null && <span className="line-clamp-1 text-muted-foreground text-meta">{item.body}</span>}
                {item.created_at !== null && (
                    <time
                        className="text-muted-foreground text-meta tabular-nums"
                        dateTime={item.created_at}
                        title={formatDateTime(item.created_at, locale)}
                    >
                        {formatRelativeTime(item.created_at, locale)}
                    </time>
                )}
            </span>
        </>
    );

    if (href !== null) {
        return (
            <Link
                href={href as never}
                {...{ [NOTIFICATION_ROW_ATTR]: "" }}
                className={className}
                onClick={(event: MouseEvent<HTMLAnchorElement>) => onLinkClick(event, item)}
            >
                {content}
            </Link>
        );
    }
    return (
        <button type="button" {...{ [NOTIFICATION_ROW_ATTR]: "" }} className={className} onClick={() => onActionClick(item)}>
            {content}
        </button>
    );
}
