"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { RecordCard } from "#/components/record/record-card";
import { RecordHeader } from "#/components/record/record-header";
import { RECORD_STACK, RECORD_WIDTH } from "#/components/record/record-layout";
import { Button } from "#/components/ui/button";
import { Progress } from "#/components/ui/progress";
import { Skeleton } from "#/components/ui/skeleton";
import { HardDrive, type LucideIcon, Package, ShoppingBag } from "#/icons";
import { formatNumber, formatWithPattern } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { type PlanMeter, usePlanUsage } from "#/lib/queries/domains";
import { routes } from "#/lib/routes";
import { useCan } from "#/lib/shop/shop-context";
import { cn } from "#/lib/utils";

import { formatStorage, meterLevel } from "./plan-meter";

const METERS = [
    { key: "products", field: "products", icon: Package },
    { key: "storage", field: "storage_bytes", icon: HardDrive },
    { key: "orders", field: "orders_this_month", icon: ShoppingBag },
] as const;

/**
 * Settings → Plan and usage (`/<shop>/settings/plan`): products, storage and this month's orders
 * against the plan's limits, for every member. Full products or storage stop new ones; orders are
 * never stopped, and the page says so.
 */
export function PlanSettings() {
    const t = useTranslations("PlanUsage");
    const locale = useLocale() as Locale;
    const { data, isPending, isError } = usePlanUsage();
    const canPay = useCan("billing.manage");
    const count = (value: number) => formatNumber(value, locale);

    return (
        <section className={cn(RECORD_WIDTH.single, RECORD_STACK)}>
            <RecordHeader
                title={t("title")}
                subtitle={data?.plan_name ? t("subtitle", { plan: data.plan_name }) : t("noPlan")}
                actions={
                    canPay ? (
                        <Button variant="outline" size="sm" render={<Link href={routes.subscription.generate()} />}>
                            {t("billing")}
                        </Button>
                    ) : undefined
                }
            />
            <RecordCard title={t("card")} bodyClassName="gap-0 py-1">
                {isPending && (
                    <div className="flex flex-col gap-6 py-4" aria-busy="true">
                        {METERS.map(({ key }) => (
                            <div key={key} className="flex flex-col gap-2.5">
                                <Skeleton className="h-4 w-40" />
                                <Skeleton className="h-2 w-full" />
                            </div>
                        ))}
                    </div>
                )}
                {isError && <p className="py-3 text-danger text-ui">{t("loadFailed")}</p>}
                {data && (
                    <ul className="flex flex-col divide-y divide-border-subtle">
                        {METERS.map(({ key, field, icon }) => (
                            <MeterRow
                                key={key}
                                name={key}
                                icon={icon}
                                meter={data[field]}
                                format={key === "storage" ? (value) => formatStorage(value, count) : count}
                                note={
                                    key === "orders"
                                        ? t("note.orders", {
                                              date: formatWithPattern(`${data.orders_reset_on}T12:00:00`, "d MMMM", locale),
                                          })
                                        : t(`note.${key}`)
                                }
                            />
                        ))}
                    </ul>
                )}
            </RecordCard>
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-lg bg-inset p-4">
                <div className="flex min-w-0 flex-col gap-0.5">
                    <h2 className="font-medium text-foreground text-ui">{t("more.title")}</h2>
                    <p className="text-muted-foreground text-ui">{t("more.body")}</p>
                </div>
                <Button
                    variant="outline"
                    size="sm"
                    render={
                        <Link
                            href={{
                                pathname: routes.support.create.generate(),
                                query: { topic: "billing", from: routes.settings.plan.generate() },
                            }}
                        />
                    }
                >
                    {t("more.action")}
                </Button>
            </div>
        </section>
    );
}

function MeterRow({
    name,
    icon: Icon,
    meter,
    format,
    note,
}: {
    name: "products" | "storage" | "orders";
    icon: LucideIcon;
    meter: PlanMeter;
    format: (value: number) => string;
    note: string;
}) {
    const t = useTranslations("PlanUsage");
    const { limit, used } = meter;
    const level = meterLevel(meter);
    const tone = level === "ok" ? "primary" : level === "near" || name === "orders" ? "warning" : "danger";
    const warning =
        limit === null || level === "ok"
            ? null
            : level === "near"
              ? t(`near.${name}`, { left: format(limit - used) })
              : t(`full.${name}`);
    return (
        <li className="flex flex-col gap-2.5 py-4" data-testid={`plan-meter-${name}`}>
            <div className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-2 font-medium text-foreground text-ui">
                    <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                    {t(name)}
                </span>
                <span className="text-muted-foreground text-ui">
                    {limit === null
                        ? t("unlimited", { used: format(used) })
                        : t("usedOf", { used: format(used), limit: format(limit) })}
                </span>
            </div>
            {limit !== null && (
                <Progress
                    aria-label={t(name)}
                    tone={tone}
                    className="h-2"
                    value={limit === 0 ? 100 : Math.round((used / limit) * 100)}
                />
            )}
            <p
                className={cn(
                    "text-meta",
                    warning === null && "text-muted-foreground",
                    warning !== null && (tone === "danger" ? "text-danger" : "text-warning"),
                )}
            >
                {warning ?? note}
            </p>
        </li>
    );
}
