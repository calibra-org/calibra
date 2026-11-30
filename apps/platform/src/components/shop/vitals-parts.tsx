"use client";

import { useLocale, useTranslations } from "next-intl";

import { SeverityMarker } from "#/components/charts/SeverityMarker";
import { formatDecimal, formatMs } from "#/components/infrastructure/format";
import { cn } from "#/lib/utils";
import { levelOfRating, type VitalMetric } from "#/lib/vitals";

/** A Web Vitals value as the console prints it: milliseconds / seconds like every latency, CLS as a 2-decimal score. */
export function formatVital(metric: VitalMetric | string, value: number | null | undefined, locale: string): string {
    if (value === null || value === undefined) return "—";
    return metric === "CLS" ? formatDecimal(value, locale, 2) : formatMs(value, locale);
}

/**
 * A p75 graded by its rating: the value in text ink, plus the console's severity shape (triangle
 * for needs improvement, octagon for poor) and the rating word for screen readers. Good values
 * carry no mark, like every other graded figure in the console.
 */
export function RatedVital({
    metric,
    value,
    rating,
    className,
}: {
    metric: VitalMetric | string;
    value: number | null | undefined;
    rating: string | null | undefined;
    className?: string;
}) {
    const t = useTranslations("Speed");
    const locale = useLocale();
    const level = levelOfRating(rating);
    const flagged = level === "warning" || level === "critical";
    return (
        <span className={cn("inline-flex items-center justify-end gap-1.5", className)}>
            {flagged ? (
                <span className={cn("inline-flex", level === "critical" ? "text-danger" : "text-warning")}>
                    <SeverityMarker level={level} className="size-2.5" />
                </span>
            ) : null}
            <span className={cn("tabular-nums", flagged && "font-medium")}>{formatVital(metric, value, locale)}</span>
            {rating === "good" || rating === "ni" || rating === "poor" ? (
                <span className="sr-only">{t(`rating.${rating}`)}</span>
            ) : null}
        </span>
    );
}
