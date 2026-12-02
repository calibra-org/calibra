"use client";

import type { Locale } from "@raayti/shared/i18n";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";

import { ScrollArea } from "#/components/ui/scroll-area";
import { formatMoney, formatNumber } from "#/lib/format";
import type { AdminRegionalCounty } from "#/lib/types";

import { countyLabel } from "./county-names";
import { type HeatmapMetric, metricValue } from "./heatmap-scale";
import { itemVariants, listVariants } from "./motion-variants";

interface CountyListProps {
    counties: AdminRegionalCounty[];
    metric: HeatmapMetric;
    locale: Locale;
}

/**
 * Counties (شهرستان) list rendered inside the province sidebar — mirrors the country view's
 * `TopProvinceList` shape (flex-1 card + `ScrollArea h-full`) so when the operator toggles
 * between modes the sidebar measures the same height and there's zero layout shift.
 */
export function CountyList({ counties, metric, locale }: CountyListProps) {
    const t = useTranslations("Dashboard.regional");
    const tCommon = useTranslations("Common");

    const ranked = [...counties].sort((a, b) => metricValue(b, metric) - metricValue(a, metric));

    if (ranked.length === 0) {
        return (
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border bg-card shadow-xs">
                <p className="py-4 text-center text-muted-foreground text-meta">{tCommon("noResults")}</p>
            </div>
        );
    }

    const max = Math.max(...ranked.map((c) => metricValue(c, metric)), 1);

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card shadow-xs">
            <ScrollArea className="h-full">
                <motion.ul className="flex flex-col gap-2 p-3" variants={listVariants} initial="hidden" animate="show">
                    {ranked.map((county, index) => {
                        const value = metricValue(county, metric);
                        const percent = (value / max) * 100;
                        const formatted = metric === "revenue" ? formatMoney(value, locale) : formatNumber(value, locale);
                        const key = `${county.matched ? "c" : "u"}-${index.toString()}-${county.name.fa}`;
                        return (
                            <motion.li
                                key={key}
                                variants={itemVariants}
                                className="flex flex-col gap-1 rounded p-1.5 transition-colors hover:bg-accent"
                            >
                                <div className="flex items-center justify-between gap-2 text-meta">
                                    <span
                                        className={
                                            county.matched
                                                ? "truncate font-medium"
                                                : "truncate font-medium text-muted-foreground italic"
                                        }
                                    >
                                        {countyLabel(county.name, locale)}
                                        {!county.matched ? (
                                            <span className="ms-1 text-micro text-muted-foreground">{t("unmatchedCounty")}</span>
                                        ) : null}
                                    </span>
                                    <span className="shrink-0 tabular-nums">{formatted}</span>
                                </div>
                                <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                                    <div className="h-full bg-primary" style={{ width: `${percent}%` }} />
                                </div>
                            </motion.li>
                        );
                    })}
                </motion.ul>
            </ScrollArea>
        </div>
    );
}
