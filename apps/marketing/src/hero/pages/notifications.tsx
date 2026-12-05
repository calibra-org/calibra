import type { PageGlyph } from "#/icons/page-glyphs";

import type { HeroPageId } from "../nav";

import { Icon, IsolatedText, num } from "./kit";

/**
 * The topbar bell's popover (`apps/admin/src/components/NotificationBell.tsx`), its own chunk, fetched
 * on the first click: 360px of popover paper under the bell, the header with the unread count and
 * «خواندن همه», then «امروز» and «قبل‌تر», each row an icon disc, the title (semibold while unread,
 * with the unread dot in the inline-start gutter and the unread wash), a one-line body and the time.
 * A row opens what it names: #1048 its preview sheet, the others their page in the frame.
 */

export interface HeroNotification {
    id: string;
    icon: PageGlyph;
    title: string;
    body: string;
    time: string;
    group: "today" | "earlier";
    /** What a click opens: the order sheet, or a page of the frame. */
    opens: "sheet" | HeroPageId;
}

export const NOTIFICATIONS: readonly HeroNotification[] = [
    {
        id: "order-1048",
        icon: "receipt",
        title: "سفارش جدید #۱۰۴۸",
        body: "سارا محمدی · ۵۷۱٬۹۰۰٬۰۰۰ تومان",
        time: "همین حالا",
        group: "today",
        opens: "sheet",
    },
    {
        id: "low-stock",
        icon: "triangleAlert",
        title: "موجودی رو به اتمام است",
        body: "ساعت هوشمند شیائومی · ۳ عدد باقی مانده",
        time: "۲ ساعت پیش",
        group: "today",
        opens: "products",
    },
    {
        id: "review",
        icon: "messageSquare",
        title: "دیدگاه تازه در انتظار بررسی",
        body: "هدفون بی‌سیم ایرپاد ۴ · ۵ ستاره",
        time: "۳ ساعت پیش",
        group: "today",
        opens: "reviews",
    },
    {
        id: "return",
        icon: "rotateCcw",
        title: "درخواست مرجوعی تازه",
        body: "مرجوعی #۲۰۹ برای سفارش #۱۰۴۳",
        time: "۵ ساعت پیش",
        group: "today",
        opens: "returns",
    },
    {
        id: "export",
        icon: "download",
        title: "خروجی سفارش‌ها آماده است",
        body: "۷۸ سفارش در یک فایل CSV",
        time: "دیروز",
        group: "earlier",
        opens: "orders",
    },
    {
        id: "order-1045",
        icon: "receipt",
        title: "سفارش جدید #۱۰۴۵",
        body: "امیر حسینی · ۱۷۹٬۰۰۰٬۰۰۰ تومان",
        time: "دیروز",
        group: "earlier",
        opens: "orders",
    },
];

/** Unread at first: the new order (once it has arrived), the low stock and the review. */
export const INITIALLY_UNREAD: readonly string[] = ["order-1048", "low-stock", "review"];

const GROUPS = [
    ["today", "امروز"],
    ["earlier", "قبل‌تر"],
] as const;

/** Clicks are delegated to the hero's island (`data-bell-pick`, `data-bell-mark-all`), like every hero control. */
export default function NotificationsPopover({
    items,
    unread,
    closing = false,
}: {
    items: readonly HeroNotification[];
    unread: ReadonlySet<string>;
    /** Set for the 150ms exit, before the island unmounts it. */
    closing?: boolean;
}) {
    const count = items.filter((item) => unread.has(item.id)).length;
    return (
        <div
            data-bell-popover=""
            data-ending-style={closing ? "" : undefined}
            className="hx-popover absolute end-0 top-full z-40 mt-2 flex w-[22.5rem] flex-col overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-popover"
        >
            <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-border border-b px-4">
                <div className="flex min-w-0 items-baseline gap-2">
                    <span className="font-semibold text-ui">اعلان‌ها</span>
                    {count > 0 && (
                        <span className="truncate text-muted-foreground text-meta tabular-nums">{num(count)} خوانده‌نشده</span>
                    )}
                </div>
                <span
                    data-bell-mark-all={count === 0 ? undefined : ""}
                    className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 font-medium text-meta transition-colors duration-150 hover:duration-0 ${
                        count === 0 ? "text-disabled" : "cursor-pointer text-foreground hover:bg-accent"
                    }`}
                >
                    <Icon name="checkCheck" className="size-3.5" />
                    خواندن همه
                </span>
            </div>
            {GROUPS.map(([group, label]) => {
                const rows = items.filter((item) => item.group === group);
                if (rows.length === 0) return null;
                return (
                    <div key={group}>
                        <div className="border-border border-b bg-popover px-4 py-1.5 font-medium text-muted-foreground text-meta">
                            {label}
                        </div>
                        <div className="divide-y divide-border-subtle">
                            {rows.map((item) => {
                                const isUnread = unread.has(item.id);
                                return (
                                    <span
                                        key={item.id}
                                        data-bell-pick={item.id}
                                        className={`relative flex w-full cursor-pointer items-start gap-3 py-2.5 ps-6 pe-4 text-start transition-colors hover:bg-accent ${
                                            isUnread ? "bg-unread" : ""
                                        }`}
                                    >
                                        {isUnread && (
                                            <span className="absolute start-2.5 top-4 size-1.5 rounded-full bg-unread-dot" />
                                        )}
                                        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                                            <Icon name={item.icon} className="size-3.5" />
                                        </span>
                                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                            <span className={`truncate text-ui ${isUnread ? "font-semibold" : "font-medium"}`}>
                                                {item.title}
                                            </span>
                                            <span className="line-clamp-1 text-muted-foreground text-meta">
                                                <IsolatedText text={item.body} />
                                            </span>
                                            <span className="text-muted-foreground text-meta tabular-nums">{item.time}</span>
                                        </span>
                                    </span>
                                );
                            })}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
