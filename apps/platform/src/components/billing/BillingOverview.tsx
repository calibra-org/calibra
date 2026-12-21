"use client";

import { useLocale, useTranslations } from "next-intl";

import { Code } from "#/components/Code";
import { Money } from "#/components/Money";
import { InlineEmpty, Panel } from "#/components/Panel";
import { StatTile } from "#/components/StatTile";
import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { Calendar, CheckCircle2, LifeBuoy, Power, Receipt, TriangleAlert, Wallet, Wrench } from "#/icons";
import {
    formatCalendarDate,
    formatCount,
    formatMoneyCompact,
    formatMoneyExact,
    formatNumber,
    formatRelativeDays,
    formatRelativeTime,
} from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useOverviewAttention } from "#/lib/queries";
import { routes } from "#/lib/routes";
import type { AttentionShop, Overview, SupportAttention } from "#/lib/types";
import { cn } from "#/lib/utils";

/**
 * Overview billing tiles (§6.2): MRR (ARR beneath), Overdue (danger when > 0, links to the overdue
 * invoices), Due for suspension (links to the flagged shops) and Collected 30d. Money is compact
 * toman with the exact amount on hover.
 */
export function BillingKpiTiles({ billing }: { billing: Overview["billing"] | undefined }) {
    const t = useTranslations("Attention");
    const locale = useLocale();
    if (!billing)
        return (
            <>
                {["b1", "b2", "b3", "b4"].map((k) => (
                    <Skeleton key={k} className="h-[8.375rem] rounded-lg" />
                ))}
            </>
        );
    return (
        <>
            <StatTile
                label={t("mrr")}
                icon={Wallet}
                tone="accent"
                value={<Money value={billing.mrr} compact />}
                empty={billing.mrr === 0}
                sub={t("arr", { amount: formatMoneyCompact(billing.arr, locale) })}
            />
            <StatTile
                href={routes.billing.overview.generate(undefined, { tab: "invoices", itab: "overdue" })}
                label={t("overdue")}
                icon={TriangleAlert}
                tone={billing.overdue_total > 0 ? "danger" : "default"}
                value={<Money value={billing.overdue_total} compact />}
                empty={billing.overdue_total === 0}
                sub={t("overdueCount", { count: billing.overdue_count })}
            />
            <StatTile
                href={routes.tenants.list.generate(undefined, { billing: "flagged", tab: "all" })}
                label={t("dueForSuspension")}
                icon={Power}
                tone={billing.flagged_count > 0 ? "danger" : "default"}
                value={formatCount(billing.flagged_count, locale)}
                empty={billing.flagged_count === 0}
                sub={t("flaggedSub", { count: billing.flagged_count })}
            />
            <StatTile
                label={t("collected30d")}
                icon={Receipt}
                value={<Money value={billing.collected_30d} compact />}
                empty={billing.collected_30d === 0}
                sub={t("collectedSub")}
            />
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
        <section className="flex flex-col">
            <h3 className="flex items-center gap-2 font-medium text-muted-foreground text-xs">
                <span
                    className={cn(
                        "size-1.5 rounded-full",
                        tone === "danger" && "bg-danger",
                        tone === "warning" && "bg-warning",
                        tone === "info" && "bg-info",
                        tone === "neutral" && "bg-muted-foreground",
                    )}
                    aria-hidden="true"
                />
                {title}
            </h3>
            <ul className="mt-1 flex flex-col divide-y divide-border-subtle">{children}</ul>
        </section>
    );
}

function ShopRow({ shop, children, actions }: { shop: AttentionShop; children?: React.ReactNode; actions?: React.ReactNode }) {
    return (
        <li className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm">
            <Link
                href={routes.tenants.detail.generate({ id: shop.tenant.id }, { tab: "billing" })}
                className="font-medium hover:underline"
            >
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
        <Panel title={t("title")} className="h-full" bodyClassName="flex flex-1 flex-col gap-4">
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
                  data.going_quiet.length === 0 &&
                  supportQuiet(data.support)) ? (
                <InlineEmpty icon={CheckCircle2} tone="success" className="flex-1">
                    <span className="block text-foreground">{t("allClear")}</span>
                    <span className="block text-xs">{t("allClearHint")}</span>
                </InlineEmpty>
            ) : (
                <>
                    {supportQuiet(data.support) ? null : (
                        <Section title={t("support")} tone={data.support.breached > 0 ? "danger" : "warning"}>
                            <li className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm">
                                <LifeBuoy className="size-4 text-muted-foreground" aria-hidden="true" />
                                <span className="flex flex-1 flex-wrap items-center gap-x-3 text-xs">
                                    <Link
                                        href={routes.support.inbox.generate(undefined, { view: "sla" })}
                                        className={cn(
                                            "hover:underline",
                                            data.support.breached > 0 ? "text-danger" : "text-muted-foreground",
                                        )}
                                    >
                                        {t("supportBreached", { n: formatNumber(data.support.breached, locale) })}
                                    </Link>
                                    <Link
                                        href={routes.support.inbox.generate(undefined, { view: "urgent" })}
                                        className={cn(
                                            "hover:underline",
                                            data.support.urgent > 0 ? "text-warning" : "text-muted-foreground",
                                        )}
                                    >
                                        {t("supportUrgent", { n: formatNumber(data.support.urgent, locale) })}
                                    </Link>
                                    <Link
                                        href={routes.support.inbox.generate(undefined, { view: "unassigned" })}
                                        className="text-muted-foreground hover:underline"
                                    >
                                        {t("supportUnassigned", { n: formatNumber(data.support.unassigned, locale) })}
                                    </Link>
                                </span>
                                <Button size="sm" variant="ghost" render={<Link href={routes.support.inbox.generate()} />}>
                                    {t("open")}
                                </Button>
                            </li>
                        </Section>
                    )}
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
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                render={
                                                    <Link
                                                        href={routes.tenants.detail.generate(
                                                            { id: shop.tenant.id },
                                                            { tab: "billing" },
                                                        )}
                                                    />
                                                }
                                            >
                                                {t("open")}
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
                                    className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm"
                                >
                                    <Link
                                        href={routes.tenants.detail.generate({ id: cert.tenant.id }, { tab: "domains" })}
                                        className="hover:underline"
                                    >
                                        <Code bare className="font-medium text-foreground">
                                            {cert.domain}
                                        </Code>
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
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            render={
                                                <Link
                                                    href={routes.tenants.detail.generate(
                                                        { id: shop.tenant.id },
                                                        { tab: "billing" },
                                                    )}
                                                />
                                            }
                                        >
                                            {t("extend")}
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
                                <li
                                    key={shop.tenant.id}
                                    className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm"
                                >
                                    <Link
                                        href={routes.tenants.detail.generate({ id: shop.tenant.id }, { tab: "health" })}
                                        className="font-medium hover:underline"
                                    >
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
        </Panel>
    );
}

/** True when Support needs nothing from the overview: no breached, urgent or unassigned open tickets. */
function supportQuiet(support: SupportAttention | undefined): boolean {
    return !support || (support.breached === 0 && support.urgent === 0 && support.unassigned === 0);
}
