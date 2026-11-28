"use client";

import { motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";

import { Panel } from "#/components/Panel";
import { formatBytes, formatNumber } from "#/lib/format";
import type { TenantDetail } from "#/lib/types";
import { cn } from "#/lib/utils";

/**
 * Plan usage vs caps (C5). Orders compare **this Tehran month** against `max_orders_per_month`
 * (not lifetime orders), staff against `max_staff`. A missing cap reads "unlimited" with no bar;
 * ≥ 80% is warning-toned and ≥ 100% danger with an "over the cap" label.
 */
export function PlanUsageCard({ shop }: { shop: TenantDetail }) {
    const t = useTranslations("PlanLimits");
    const locale = useLocale();
    const reduce = useReducedMotion();
    const limits = (shop.plan.limits ?? {}) as Record<string, number>;
    const count = (n: number) => formatNumber(n, locale);
    const rows = [
        { key: "products", label: t("products"), used: shop.usage.products, cap: limits.max_products, fmt: count },
        {
            key: "orders",
            label: t("ordersMonth"),
            used: shop.usage.orders_this_month,
            cap: limits.max_orders_per_month,
            fmt: count,
        },
        { key: "staff", label: t("staff"), used: shop.usage.staff, cap: limits.max_staff, fmt: count },
        {
            key: "storage",
            label: t("storage"),
            used: shop.usage.storage_bytes,
            cap: limits.max_storage_bytes,
            fmt: (n: number) => formatBytes(n, locale),
        },
    ];

    return (
        <Panel
            title={t("title")}
            action={<span className="text-muted-foreground text-xs">{shop.plan.name}</span>}
            bodyClassName="grid gap-x-8 gap-y-4 sm:grid-cols-2"
        >
            {rows.map((row) => {
                const hasCap = typeof row.cap === "number";
                const ratio = hasCap && (row.cap as number) > 0 ? row.used / (row.cap as number) : hasCap ? 1 : 0;
                const over = hasCap && ratio >= 1;
                const near = hasCap && ratio >= 0.8 && !over;
                return (
                    <div key={row.key} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-3 text-sm">
                            <span>{row.label}</span>
                            <span className="flex items-center gap-2 text-muted-foreground tabular-nums">
                                {over ? <span className="font-medium text-danger text-xs">{t("overCap")}</span> : null}
                                {t("usedOf", {
                                    used: row.fmt(row.used),
                                    cap: hasCap ? row.fmt(row.cap as number) : t("unlimited"),
                                })}
                            </span>
                        </div>
                        {hasCap ? (
                            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                                <motion.div
                                    className={cn("h-full rounded-full", over ? "bg-danger" : near ? "bg-warning" : "bg-primary")}
                                    initial={reduce ? false : { width: 0 }}
                                    animate={{ width: `${Math.max(2, Math.min(100, Math.round(ratio * 100)))}%` }}
                                    transition={reduce ? { duration: 0 } : { duration: 0.5, ease: "easeOut" }}
                                />
                            </div>
                        ) : null}
                    </div>
                );
            })}
        </Panel>
    );
}
