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

const LAYOUTS = {
    row: "grid grid-cols-3 gap-y-5",
    fit: "grid auto-cols-fr grid-flow-col gap-x-1 sm:gap-x-4",
    grid: "grid grid-cols-2 gap-3",
} as const;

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
    /** `row`: three a row on phones, one row from `sm`; `fit`: always one row (the footer's strip); `grid`: two a row. */
    layout?: "row" | "fit" | "grid";
    items?: readonly BadgeItem[];
    className?: string;
}) {
    const t = useTranslations("bazaar.shell.trust");
    const rows =
        items && items.length > 0
            ? items.map((item) => ({ key: item.title, icon: BADGE_ICONS[item.icon] ?? BadgeCheck, title: item.title }))
            : TRUST.map(({ key, icon }) => ({ key, icon, title: t(key) }));
    const columns = ROW_COLUMNS[Math.min(Math.max(rows.length, 3), 6)];
    const fit = layout === "fit";
    return (
        <ul className={cn(LAYOUTS[layout], layout === "row" && columns, className)}>
            {rows.map(({ key, icon: Icon, title }) => (
                <li key={key} className="flex flex-col items-center gap-2 text-center">
                    <span
                        className={cn(
                            "grid place-items-center rounded-full bg-accent-soft text-accent-ink",
                            fit ? "size-10 sm:size-12" : "size-12",
                        )}
                    >
                        <Icon aria-hidden="true" strokeWidth={1.6} className={fit ? "size-5 sm:size-6" : "size-6"} />
                    </span>
                    <span
                        className={cn("font-medium text-muted-foreground", fit ? "text-caption sm:text-body-sm" : "text-body-sm")}
                    >
                        {title}
                    </span>
                </li>
            ))}
        </ul>
    );
}
