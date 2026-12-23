import { CircleCheck, Clock, Flame, PackageX } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";
import type { StockStatus } from "#/lib/variations";
import { cn } from "#/templates/bazaar/lib/cn";

/** In stock / backorder / sold out, plus "only N left" urgency when the API flags low stock. */
export function StockLabel({
    stock,
    lowStockCount,
    className,
}: {
    stock: StockStatus;
    lowStockCount: number | null;
    className?: string;
}) {
    return (
        <p className={cn("text-body-sm font-bold", className)}>
            <StockContent stock={stock} lowStockCount={lowStockCount} />
        </p>
    );
}

function StockContent({ stock, lowStockCount }: { stock: StockStatus; lowStockCount: number | null }) {
    const t = useTranslations("product");
    if (stock === "out_of_stock") {
        return (
            <span className="flex items-center gap-1.5 text-danger-ink">
                <PackageX aria-hidden="true" className="size-4.5" />
                {t("outOfStock")}
            </span>
        );
    }
    if (stock === "on_backorder") {
        return (
            <span className="flex items-center gap-1.5 text-warning-ink">
                <Clock aria-hidden="true" className="size-4.5" />
                {t("onBackorder")}
            </span>
        );
    }
    if (lowStockCount !== null) return <OnlyLeft count={lowStockCount} iconClassName="size-4.5" />;
    return (
        <span className="flex items-center gap-1.5 text-success-ink">
            <CircleCheck aria-hidden="true" className="size-4.5" />
            {t("inStock")}
        </span>
    );
}

/** "Only N left" with its flame (the stock line, and the row over the phone's buy bar). */
export function OnlyLeft({ count, iconClassName }: { count: number; iconClassName?: string }) {
    const t = useTranslations("bazaar.pdp");
    const locale = useLocale();
    return (
        <span className="flex items-center gap-1.5 font-bold text-sale-ink">
            <Flame aria-hidden="true" className={cn("size-4", iconClassName)} />
            {t("onlyLeft", { count, formatted: formatNumber(count, locale) })}
        </span>
    );
}
