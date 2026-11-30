"use client";

import { Meter } from "@base-ui/react/meter";
import { useLocale, useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

/**
 * How much of a capped deal's allocation is sold ("۷۲٪ فروخته شده"), on Base UI `Meter` (a known
 * range, not task progress): the label above, a pill track filling from the start edge. Over 80%
 * the fill turns to the urgent deal colour. `tone="onDeal"` sits it on the accent deal band.
 */
export function SoldMeter({
    percent,
    tone = "default",
    className,
}: {
    percent: number;
    tone?: "default" | "onDeal";
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const locale = useLocale();
    const value = Math.max(0, Math.min(100, Math.round(percent)));
    const label = t("soldPercent", { percent: formatNumber(value, locale) });
    const hot = value >= 80;
    return (
        <Meter.Root
            value={value}
            min={0}
            max={100}
            aria-label={label}
            getAriaValueText={() => label}
            className={cn("flex flex-col gap-1", className)}
        >
            <Meter.Label
                className={cn(
                    "text-caption leading-4 font-medium",
                    tone === "onDeal" ? "text-deal-foreground" : hot ? "text-deal-ink" : "text-muted-foreground",
                )}
            >
                {label}
            </Meter.Label>
            <Meter.Track
                className={cn(
                    "relative h-1.5 w-full overflow-hidden rounded-pill",
                    tone === "onDeal" ? "bg-deal-foreground/30" : "bg-muted",
                )}
            >
                <Meter.Indicator
                    className={cn(
                        "h-full rounded-pill transition-[width] duration-500",
                        tone === "onDeal" ? "bg-deal-foreground" : hot ? "bg-deal" : "bg-accent",
                    )}
                />
            </Meter.Track>
        </Meter.Root>
    );
}
