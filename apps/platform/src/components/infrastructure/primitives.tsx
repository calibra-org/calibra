"use client";

import { useLocale, useTranslations } from "next-intl";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

import { InlineEmpty } from "#/components/Panel";
import { IconButton } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { CircleSlash, Copy } from "#/icons";
import { copyText } from "#/lib/clipboard";
import type { InfraLevel, InfraRange } from "#/lib/types";
import { cn } from "#/lib/utils";

import { infraFormatters, type InfraFormatters, ratioLevel } from "./format";
import { UsageBar } from "./shared";

/**
 * Building blocks of the Infrastructure page only (English, `Infra` namespace). Pieces the shop
 * page reuses live in `shared.tsx`.
 */

/** Shared live-view state: auto-refresh pause + the chart range, set once in the view header. */
export interface InfraLive {
    paused: boolean;
    range: InfraRange;
}

const InfraLiveContext = createContext<InfraLive>({ paused: false, range: "1h" });

export function InfraLiveProvider({ value, children }: { value: InfraLive; children: ReactNode }) {
    return <InfraLiveContext.Provider value={value}>{children}</InfraLiveContext.Provider>;
}

export function useInfraLive(): InfraLive {
    return useContext(InfraLiveContext);
}

/** Every infrastructure formatter bound to the page's locale (always `en`, see `EnglishOnly`). */
export function useInfraFormat(): InfraFormatters {
    const locale = useLocale();
    return useMemo(() => infraFormatters(locale), [locale]);
}

/** A section that is `available: false` — the reason in plain words, never a red error. */
export function Unavailable({ reason, className }: { reason: string | null | undefined; className?: string }) {
    const t = useTranslations("Infra");
    const key = reason ?? "error";
    return (
        <InlineEmpty icon={CircleSlash} className={className}>
            <span className="font-medium text-foreground">{t("unavailable")}</span>
            <span className="ms-1.5">{t.has(`reason.${key}`) ? t(`reason.${key}`) : t("reason.error")}</span>
        </InlineEmpty>
    );
}

/** "Updated 12s ago", re-rendered every second from the query's `dataUpdatedAt`. */
export function UpdatedAgo({ at, paused }: { at: number; paused: boolean }) {
    const t = useTranslations("Infra");
    const f = useInfraFormat();
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const id = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(id);
    }, []);
    if (!at) return null;
    const seconds = f.number(Math.max(0, Math.round((now - at) / 1000)));
    return (
        <span className="text-muted-foreground text-xs tabular-nums" aria-live="off">
            {paused ? t("pausedAgo", { seconds }) : t("updatedAgo", { seconds })}
        </span>
    );
}

/** Label / value rows for small fact panels (build info, bucket, backup). Long values truncate with a tooltip. */
export function Facts({ items }: { items: Array<{ label: string; value: ReactNode; title?: string }> }) {
    return (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            {items.map((item) => (
                <div key={item.label} className="contents">
                    <dt className="text-muted-foreground">{item.label}</dt>
                    <dd className="min-w-0 truncate text-end font-medium" title={item.title}>
                        {item.value}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

/** Copy `value` to the clipboard (toast on success / failure). `what` names it for the label: "Copy container name". */
export function CopyButton({ value, what, className }: { value: string; what: string; className?: string }) {
    const t = useTranslations("Infra");
    return (
        <IconButton
            size="xs"
            className={cn("text-muted-foreground", className)}
            aria-label={t("copy.label", { what })}
            onClick={() => void copyText(value, t("copy.done", { what }), t("copy.failed"))}
        >
            <Copy className="size-3.5" aria-hidden="true" />
        </IconButton>
    );
}

/** Monospace identifier (container id, image ref, SQL) on one line, truncated with the full text on hover. */
export function Mono({ children, title, className }: { children: ReactNode; title?: string; className?: string }) {
    return (
        <code className={cn("block min-w-0 truncate font-mono text-xs", className)} title={title}>
            {children}
        </code>
    );
}

export type FigureAlert = "default" | "warning" | "danger";

const FIGURE_ALERT: Record<FigureAlert, string> = {
    default: "font-medium text-foreground",
    warning: "font-medium text-warning",
    danger: "font-medium text-danger",
};

/**
 * A table figure that is quiet when healthy: zero (or no value) recedes to the faint ink, anything
 * else stands out in `alert` ink. For counts where zero is the good answer (waiting jobs, failures,
 * restarts), so the eye lands on the rows that have something.
 */
export function Figure({
    value,
    children,
    alert = "default",
}: {
    value: number | null;
    children: ReactNode;
    alert?: FigureAlert;
}) {
    const quiet = value === null || value === 0;
    return <span className={quiet ? "text-faint" : FIGURE_ALERT[alert]}>{children}</span>;
}

/** Used / limit with a small bar under it, coloured past 80% / 90% (memory per container). */
export function Meter({ used, limit, text }: { used: number | null; limit: number | null; text: string }) {
    const ratio = used !== null && limit ? used / limit : null;
    return (
        <span className="inline-flex w-full min-w-28 flex-col items-end gap-1">
            <span>{text}</span>
            {ratio !== null ? <UsageBar ratio={ratio} level={ratioLevel(ratio)} className="h-1 w-20" /> : null}
        </span>
    );
}

/** Placeholder rows while a table's first payload is in flight. */
export function TableSkeleton({ rows = 4 }: { rows?: number }) {
    return (
        <div className="flex flex-col gap-2 p-4" aria-hidden="true">
            {Array.from({ length: rows }, (_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
            ))}
        </div>
    );
}

export interface SummaryItem {
    key: string;
    label: string;
    level: InfraLevel;
}

const SUMMARY_DOT: Record<InfraLevel, string> = {
    ok: "bg-success",
    warning: "bg-warning",
    critical: "bg-danger",
    unknown: "bg-muted-foreground",
};

/**
 * One scannable line of counts ("14 running · 1 exited · 1 unhealthy"), worst first. Each item is
 * a dot plus words, so the level never rests on colour alone.
 */
export function SummaryLine({ items, label }: { items: SummaryItem[]; label: string }) {
    const rank: Record<InfraLevel, number> = { critical: 0, warning: 1, unknown: 2, ok: 3 };
    const ordered = [...items].sort((a, b) => rank[a.level] - rank[b.level]);
    return (
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" aria-label={label}>
            {ordered.map((item) => (
                <li key={item.key} className="inline-flex items-center gap-1.5">
                    <span className={cn("size-2 shrink-0 rounded-full", SUMMARY_DOT[item.level])} aria-hidden="true" />
                    <span
                        className={cn(
                            "tabular-nums",
                            item.level === "critical" && "font-medium text-danger",
                            item.level === "warning" && "font-medium text-warning",
                        )}
                    >
                        {item.label}
                    </span>
                </li>
            ))}
        </ul>
    );
}
