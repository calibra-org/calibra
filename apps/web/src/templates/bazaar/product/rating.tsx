import { Star } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { formatDecimal, formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

/**
 * `★ ۴٫۳ (۱۲)` — the average (one decimal) and the review count. Renders nothing without reviews:
 * a product with no rating shows no stars rather than a misleading zero.
 */
export function Rating({
    average,
    count,
    size = "sm",
    showCount = true,
    className,
}: {
    average: number | null | undefined;
    count?: number | null;
    size?: "sm" | "md";
    showCount?: boolean;
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const locale = useLocale();
    if (average === null || average === undefined || !Number.isFinite(average) || (count ?? 1) <= 0) return null;
    const shown = formatDecimal(Math.round(average * 10) / 10, locale);
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 tabular-nums",
                size === "sm" ? "text-caption" : "text-body-sm",
                className,
            )}
        >
            <span className="sr-only">{t("ratingLabel", { average: shown, count: count ?? 0 })}</span>
            <Star aria-hidden="true" className={cn("fill-star text-star", size === "sm" ? "size-3.5" : "size-4")} />
            <span aria-hidden="true" className="font-bold text-foreground">
                {shown}
            </span>
            {showCount && count ? (
                <span aria-hidden="true" className="text-muted-foreground">
                    ({formatNumber(count, locale)})
                </span>
            ) : null}
        </span>
    );
}
