import { BadgeCheck, CreditCard, Headset, type LucideIcon, RotateCcw, Truck } from "lucide-react";
import { useTranslations } from "next-intl";

import { BADGE_ICONS } from "../home/service-badges";
import { cn } from "../lib/cn";
import type { BadgeItem } from "../lib/home";

/** The five shop-neutral promises of the default trust row. */
const TRUST: { key: string; icon: LucideIcon }[] = [
    { key: "fastDelivery", icon: Truck },
    { key: "securePayment", icon: CreditCard },
    { key: "returns", icon: RotateCcw },
    { key: "support", icon: Headset },
    { key: "original", icon: BadgeCheck },
];

/** From `sm` up every promise sits in one row (three to six of them). */
const ROW_COLUMNS: Record<number, string> = {
    3: "sm:grid-cols-3",
    4: "sm:grid-cols-4",
    5: "sm:grid-cols-5",
    6: "sm:grid-cols-6",
};

/**
 * A row (or grid) of the shop's trust promises: icon + one line each. Without `items` it shows the
 * five shop-neutral promises (`bazaar.shell.trust.*`); the footer's promise block passes the
 * merchant's own. Used by the footer and the product page.
 */
export function TrustBadges({
    layout = "row",
    items,
    className,
}: {
    layout?: "row" | "grid";
    items?: readonly BadgeItem[];
    className?: string;
}) {
    const t = useTranslations("bazaar.shell.trust");
    const rows =
        items && items.length > 0
            ? items.map((item) => ({ key: item.title, icon: BADGE_ICONS[item.icon] ?? BadgeCheck, title: item.title }))
            : TRUST.map(({ key, icon }) => ({ key, icon, title: t(key) }));
    const columns = ROW_COLUMNS[Math.min(Math.max(rows.length, 3), 6)];
    return (
        <ul className={cn(layout === "row" ? cn("grid grid-cols-3 gap-y-5", columns) : "grid grid-cols-2 gap-3", className)}>
            {rows.map(({ key, icon: Icon, title }) => (
                <li key={key} className="flex flex-col items-center gap-2 text-center">
                    <span className="grid size-12 place-items-center rounded-full bg-accent-soft text-accent-ink">
                        <Icon aria-hidden="true" strokeWidth={1.6} className="size-6" />
                    </span>
                    <span className="text-body-sm font-medium text-muted-foreground">{title}</span>
                </li>
            ))}
        </ul>
    );
}
