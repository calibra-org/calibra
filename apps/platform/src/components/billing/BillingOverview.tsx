"use client";

import { useLocale, useTranslations } from "next-intl";

import { StatCard } from "#/components/StatCard";
import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { Calendar, CheckCircle2, Power, Receipt, TriangleAlert, Wallet, Wrench } from "#/icons";
import { formatCalendarDate, formatMoneyExact, formatNumber, formatRelativeDays, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useOverviewAttention } from "#/lib/queries";
import type { AttentionShop, Overview } from "#/lib/types";
import { cn } from "#/lib/utils";

/**
 * Overview billing tiles (§6.2): MRR (ARR beneath), Overdue (danger when > 0, links to the overdue
 * invoices), Due for suspension (links to the flagged shops) and Collected 30d.
 */
export function BillingKpiTiles({ billing }: { billing: Overview["billing"] | undefined }) {
    const t = useTranslations("Attention");
    const locale = useLocale();
    if (!billing)
        return (
            <>
                {["b1", "b2", "b3", "b4"].map((k) => (
                    <Skeleton key={k} className="h-28 rounded-lg" />
                ))}
            </>
        );
    return (
        <>
            <StatCard
                label={t("mrr")}
                value={formatMoneyExact(billing.mrr, locale)}
                sublabel={t("arr", { amount: formatMoneyExact(billing.arr, locale) })}
                icon={Wallet}
                tone="accent"
            />
            <Link href="/billing?tab=invoices&itab=overdue" className="block rounded-lg focus-visible:outline-2">
                <StatCard
                    label={t("overdue")}
                    value={
                        <span className={billing.overdue_total > 0 ? "text-danger" : undefined}>
                            {formatMoneyExact(billing.overdue_total, locale)}
                        </span>
                    }
                    sublabel={t("overdueCount", { count: billing.overdue_count })}
                    icon={TriangleAlert}
                />
            </Link>
            <Link href="/tenants?billing=flagged&tab=all" className="block rounded-lg focus-visible:outline-2">
                <StatCard
                    label={t("dueForSuspension")}
                    value={
                        <span className={billing.flagged_count > 0 ? "text-danger" : undefined}>
                            {formatNumber(billing.flagged_count, locale)}
                        </span>
                    }
                    sublabel={t("trialing", { count: billing.trialing_count })}
                    icon={Power}
                />
            </Link>
            <StatCard label={t("collected30d")} value={formatMoneyExact(billing.collected_30d, locale)} icon={Receipt} />
        </>
    );
}

function Section({
    title,
    tone,
    children,
}: {
    title: string;
    tone: "danger" | "warning" | "info" | "neutral";
    children: React.ReactNode;
}) {
    return (
        <section className="flex flex-col gap-1.5">
            <h3
                className={cn(
                    "font-medium text-xs uppercase tracking-wide",
                    tone === "danger" && "text-danger",
                    tone === "warning" && "text-warning",
                    tone === "info" && "text-info",
                    tone === "neutral" && "text-muted-foreground",
                )}
            >
                {title}
            </h3>
            <ul className="flex flex-col divide-y divide-border">{children}</ul>
        </section>
    );
}

function ShopRow({ shop, children, actions }: { shop: AttentionShop; children?: React.ReactNode; actions?: React.ReactNode }) {
    return (
        <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm">
            <Link href={`/tenants/${shop.tenant.id}?tab=billing`} className="font-medium hover:underline">
                {shop.tenant.name}
            </Link>
            <span className="flex flex-1 flex-wrap items-center gap-x-3 text-muted-foreground text-xs">{children}</span>
            {actions}
        </li>
    );
}

/**
 * "Needs attention" (§6.2): grouped sections that only render when non-empty — due for suspension,
 * overdue, certificates, trials ending, going quiet, maintenance. A quiet all-clear line when
 * everything is empty.
 */
export function AttentionCard({ onSuspend }: { onSuspend: (shop: AttentionShop["tenant"]) => void }) {
    const t = useTranslations("Attention");
    const locale = useLocale();
    const attention = useOverviewAttention();
    const data = attention.data;
    const money = (shop: AttentionShop) => (shop.amount_due !== undefined ? formatMoneyExact(shop.amount_due, locale) : null);
    const days = (shop: AttentionShop) =>
        shop.days_overdue !== undefined ? t("days", { n: formatNumber(shop.days_overdue, locale) }) : null;

    return (
        <div className="mission-panel flex flex-col gap-4 p-4">
            <p className="font-medium text-muted-foreground text-xs uppercase tracking-wide">{t("title")}</p>
            {attention.isPending ? (
                <div className="flex flex-col gap-2">
                    {["a1", "a2", "a3"].map((k) => (
                        <Skeleton key={k} className="h-6 w-full" />
                    ))}
                </div>
            ) : !data ||
              (data.flagged.length === 0 &&
                  data.overdue.length === 0 &&
                  data.trials_ending.length === 0 &&
                  data.maintenance.length === 0 &&
                  data.certs.length === 0 &&
                  data.going_quiet.length === 0) ? (
                <p className="flex items-center gap-2 text-muted-foreground text-sm">
                    <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
                    {t("allClear")}
                </p>
            ) : (
                <>
                    {data.flagged.length > 0 ? (
                        <Section title={t("flagged")} tone="danger">
                            {data.flagged.map((shop) => (
                                <ShopRow
                                    key={shop.tenant.id}
                                    shop={shop}
                                    actions={
                                        <span className="flex gap-1">
                                            {shop.tenant.status === "active" ? (
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    tone="danger"
                                                    onClick={() => onSuspend(shop.tenant)}
                                                >
                                                    {t("suspend")}
                                                </Button>
                                            ) : null}
                                            <Button size="sm" variant="ghost" asChild>
                                                <Link href={`/tenants/${shop.tenant.id}?tab=billing`}>{t("open")}</Link>
                                            </Button>
                                        </span>
                                    }
                                >
                                    <span className="tabular-nums">{money(shop)}</span>
                                    <span className="text-danger">{days(shop)}</span>
                                </ShopRow>
                            ))}
                        </Section>
                    ) : null}
                    {data.overdue.length > 0 ? (
                        <Section title={t("overdueSection")} tone="warning">
                            {data.overdue.map((shop) => (
                                <ShopRow key={shop.tenant.id} shop={shop}>
                                    <span className="tabular-nums">{money(shop)}</span>
                                    <span>{days(shop)}</span>
                                </ShopRow>
                            ))}
                        </Section>
                    ) : null}
                    {data.certs.length > 0 ? (
                        <Section title={t("certs")} tone="warning">
                            {data.certs.map((cert) => (
                                <li
                                    key={`${cert.tenant.id}-${cert.domain}`}
                                    className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm"
                                >
                                    <Link
                                        href={`/tenants/${cert.tenant.id}?tab=domains`}
                                        dir="ltr"
                                        className="font-medium font-mono text-xs hover:underline"
                                    >
                                        {cert.domain}
                                    </Link>
                                    <span className="flex flex-1 flex-wrap items-center gap-x-3 text-muted-foreground text-xs">
                                        <span>{cert.tenant.name}</span>
                                        <span className={cn(cert.issue === "cert_expiring" ? "text-warning" : "text-danger")}>
                                            {t(`issue_${cert.issue}`)}
                                            {cert.cert_expires_at ? ` · ${formatRelativeDays(cert.cert_expires_at, locale)}` : ""}
                                        </span>
                                    </span>
                                </li>
                            ))}
                        </Section>
                    ) : null}
                    {data.trials_ending.length > 0 ? (
                        <Section title={t("trialsEnding")} tone="info">
                            {data.trials_ending.map((shop) => (
                                <ShopRow
                                    key={shop.tenant.id}
                                    shop={shop}
                                    actions={
                                        <Button size="sm" variant="ghost" asChild>
                                            <Link href={`/tenants/${shop.tenant.id}?tab=billing`}>{t("extend")}</Link>
                                        </Button>
                                    }
                                >
                                    <Calendar className="size-3.5" aria-hidden="true" />
                                    {formatCalendarDate(shop.trial_ends_at ?? null, locale)}
                                </ShopRow>
                            ))}
                        </Section>
                    ) : null}
                    {data.going_quiet.length > 0 ? (
                        <Section title={t("goingQuiet")} tone="neutral">
                            {data.going_quiet.map((shop) => (
                                <li key={shop.tenant.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm">
                                    <Link href={`/tenants/${shop.tenant.id}?tab=health`} className="font-medium hover:underline">
                                        {shop.tenant.name}
                                    </Link>
                                    <span className="flex flex-1 flex-wrap items-center gap-x-3 text-muted-foreground text-xs">
                                        {shop.health_score !== undefined ? (
                                            <span className="tabular-nums">
                                                {t("score", { n: formatNumber(shop.health_score, locale) })}
                                            </span>
                                        ) : null}
                                        <span>
                                            {shop.last_admin_activity_at
                                                ? t("lastActivity", {
                                                      when: formatRelativeTime(shop.last_admin_activity_at, locale),
                                                  })
                                                : t("neverActive")}
                                        </span>
                                    </span>
                                </li>
                            ))}
                        </Section>
                    ) : null}
                    {data.maintenance.length > 0 ? (
                        <Section title={t("maintenance")} tone="neutral">
                            {data.maintenance.map((shop) => (
                                <ShopRow key={shop.tenant.id} shop={shop}>
                                    <Wrench className="size-3.5" aria-hidden="true" />
                                    {shop.detail ?? ""}
                                </ShopRow>
                            ))}
                        </Section>
                    ) : null}
                </>
            )}
        </div>
    );
}
