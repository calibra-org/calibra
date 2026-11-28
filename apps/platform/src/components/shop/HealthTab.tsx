"use client";

import { useLocale, useTranslations } from "next-intl";

import { Sparkline } from "#/components/Sparkline";
import { healthBandTone, StatusPill } from "#/components/StatusPill";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { RefreshCw, TriangleAlert } from "#/icons";
import { formatBytes, formatNumber, formatRelativeTime } from "#/lib/format";
import { useRecomputeHealth, useTenantHealth } from "#/lib/queries";
import type { HealthBand, HealthSignal } from "#/lib/types";
import { cn } from "#/lib/utils";

type Translate = ReturnType<typeof useTranslations<"Health">>;
type Inputs = HealthSignal["inputs"];

const SIGNAL_ORDER: HealthSignal["key"][] = ["domains", "activity", "errors", "limits"];
const LIMIT_KEYS = ["products", "orders_per_month", "staff", "storage_bytes"] as const;

const BAND_KEYS: Record<HealthBand, "bandHealthy" | "bandWarning" | "bandCritical" | "bandUnknown"> = {
    healthy: "bandHealthy",
    warning: "bandWarning",
    critical: "bandCritical",
    unknown: "bandUnknown",
};

/** Localized band label. */
export function bandLabel(t: Translate, band: HealthBand | null | undefined): string {
    return t(BAND_KEYS[band ?? "unknown"]);
}

/**
 * Localized flag chip text. `near_limit:<key>` / `over_limit:<key>` carry the cap name after the
 * colon; unknown flags fall back to the raw code so a new server flag still renders.
 */
export function flagLabel(t: Translate, flag: string): string {
    const [code, arg] = flag.split(":");
    if ((code === "near_limit" || code === "over_limit") && arg) {
        const limit = t.has(`limit_${arg}`) ? t(`limit_${arg}` as "limit_products") : arg;
        return t(code === "near_limit" ? "flag_near_limit" : "flag_over_limit", { limit });
    }
    const key = `flag_${code}`;
    return t.has(key) ? t(key as "flag_going_quiet") : flag;
}

function num(inputs: Inputs, key: string): number | null {
    const value = inputs[key];
    return typeof value === "number" ? value : null;
}

/** The raw inputs of one signal phrased as short, plain-language lines. */
function inputLines(signal: HealthSignal, t: Translate, locale: string): string[] {
    const n = (v: number) => formatNumber(v, locale);
    const i = signal.inputs;
    const lines: string[] = [];
    if (signal.key === "domains") {
        const count = num(i, "custom_domains") ?? 0;
        if (count === 0) return [t("in_noCustomDomains")];
        lines.push(t("in_customDomains", { count, failing: n(num(i, "failing_domains") ?? 0) }));
        if (typeof i.worst_domain === "string") lines.push(t("in_worstDomain", { domain: i.worst_domain }));
        const certDays = num(i, "min_cert_days");
        if (certDays !== null) lines.push(certDays < 0 ? t("in_certExpired") : t("in_certDays", { n: n(certDays) }));
        return lines;
    }
    if (signal.key === "activity") {
        const away = num(i, "days_since_admin_activity");
        lines.push(away === null ? t("in_neverActive") : t("in_lastActivity", { n: n(away) }));
        lines.push(t("in_orders", { o14: n(num(i, "orders_14d") ?? 0), baseline: n(num(i, "orders_baseline_14d") ?? 0) }));
        lines.push(t("in_logins", { n: n(num(i, "admin_logins_14d") ?? 0) }));
        return lines;
    }
    if (signal.key === "errors") {
        const requests = num(i, "requests") ?? 0;
        if (i.error_rate_unavailable === "low_traffic") lines.push(t("in_lowTraffic", { n: n(requests) }));
        else {
            const rate = num(i, "error_rate_pct") ?? 0;
            lines.push(t("in_errorRate", { rate: n(rate), requests: n(requests) }));
        }
        lines.push(t("in_jobs", { failed: n(num(i, "jobs_failed") ?? 0), partial: n(num(i, "jobs_partial") ?? 0) }));
        return lines;
    }
    let anyCap = false;
    for (const key of LIMIT_KEYS) {
        const used = num(i, `${key}_used`);
        const cap = num(i, `${key}_cap`);
        if (used === null || cap === null) continue;
        anyCap = true;
        const fmt = key === "storage_bytes" ? (v: number) => formatBytes(v, locale) : n;
        lines.push(t("in_limit", { limit: t(`limit_${key}`), used: fmt(used), cap: fmt(cap) }));
    }
    return anyCap ? lines : [t("in_noCaps")];
}

function scoreTone(score: number | null): string {
    if (score === null) return "text-muted-foreground";
    if (score >= 75) return "text-success";
    if (score >= 50) return "text-warning";
    return "text-danger";
}

function FlagChips({ flags, t }: { flags: string[]; t: Translate }) {
    if (flags.length === 0) return null;
    return (
        <div className="flex flex-wrap gap-1">
            {flags.map((flag) => (
                <span
                    key={flag}
                    className="rounded border border-border bg-muted/60 px-1.5 py-0.5 text-[11px] text-muted-foreground"
                >
                    {flagLabel(t, flag)}
                </span>
            ))}
        </div>
    );
}

function SignalCard({ signal, t, locale }: { signal: HealthSignal; t: Translate; locale: string }) {
    return (
        <div className="mission-panel flex flex-col gap-2 p-3">
            <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-medium text-sm">{t(`signal_${signal.key}`)}</h3>
                <span className="text-muted-foreground text-xs tabular-nums">
                    {t("weight", { n: formatNumber(signal.weight, locale) })}
                </span>
            </div>
            <div className={cn("font-semibold text-2xl tabular-nums leading-none", scoreTone(signal.score))}>
                {signal.score === null ? "—" : formatNumber(signal.score, locale)}
            </div>
            {signal.score === null ? (
                <p className="text-muted-foreground text-xs">
                    {t("unavailable", {
                        reason: t.has(`reason_${signal.unavailable_reason}`)
                            ? t(`reason_${signal.unavailable_reason}` as "reason_new_shop")
                            : (signal.unavailable_reason ?? ""),
                    })}
                </p>
            ) : null}
            <ul className="flex flex-col gap-0.5 text-muted-foreground text-xs">
                {inputLines(signal, t, locale).map((line) => (
                    <li key={line}>{line}</li>
                ))}
            </ul>
            <FlagChips flags={signal.flags} t={t} />
        </div>
    );
}

/**
 * Shop detail → Health: the score with its band and "computed X ago", a Recompute action, a 30-day
 * score sparkline, then one card per signal (Domains & SSL, Activity, Errors & jobs, Plan limits)
 * with its sub-score, weight, the raw inputs in plain language and its flag chips. An unavailable
 * signal says why (a shop under 14 days old, too little traffic for an error rate).
 */
export function HealthTab({ id }: { id: string }) {
    const t = useTranslations("Health");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const health = useTenantHealth(id);
    const recompute = useRecomputeHealth(id);

    if (health.isPending) {
        return (
            <div className="flex flex-col gap-3">
                <Skeleton className="h-24 w-full rounded-lg" />
                <div className="grid gap-3 md:grid-cols-2">
                    {SIGNAL_ORDER.map((key) => (
                        <Skeleton key={key} className="h-36 rounded-lg" />
                    ))}
                </div>
            </div>
        );
    }
    if (health.isError || !health.data) {
        return (
            <EmptyState
                icon={TriangleAlert}
                title={tc("errorTitle")}
                description={tc("error")}
                action={
                    <Button variant="outline" onClick={() => health.refetch()}>
                        {tc("retry")}
                    </Button>
                }
            />
        );
    }

    const data = health.data;
    const history = data.history.filter((h) => h.score !== null).map((h) => h.score as number);
    const signals = SIGNAL_ORDER.map((key) => data.signals.find((s) => s.key === key)).filter(
        (s): s is HealthSignal => s !== undefined,
    );

    return (
        <div className="flex flex-col gap-3">
            <div className="mission-panel flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
                <div className="flex items-baseline gap-3">
                    <span className={cn("font-semibold text-5xl tabular-nums leading-none", scoreTone(data.score))}>
                        {data.score === null ? "—" : formatNumber(data.score, locale)}
                    </span>
                    <div className="flex flex-col items-start gap-1">
                        <StatusPill tone={healthBandTone(data.band)}>{bandLabel(t, data.band)}</StatusPill>
                        <span className="text-muted-foreground text-xs">
                            {data.computed_at
                                ? t("computedAgo", { when: formatRelativeTime(data.computed_at, locale) })
                                : t("notComputed")}
                        </span>
                    </div>
                </div>
                {history.length > 1 ? (
                    <div className="flex flex-col gap-1">
                        <span className="text-muted-foreground text-xs">{t("history30d")}</span>
                        <Sparkline data={history} width={160} height={32} />
                    </div>
                ) : null}
                <div className="flex flex-1 flex-col gap-1.5">
                    <FlagChips flags={data.flags} t={t} />
                </div>
                <Button variant="outline" size="sm" disabled={recompute.isPending} onClick={() => recompute.mutate()}>
                    <RefreshCw className={cn("size-4", recompute.isPending && "animate-spin")} aria-hidden="true" />
                    {t("recompute")}
                </Button>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {signals.map((signal) => (
                    <SignalCard key={signal.key} signal={signal} t={t} locale={locale} />
                ))}
            </div>
            <p className="text-muted-foreground text-xs">{t("formulaNote")}</p>
        </div>
    );
}
