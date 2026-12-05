"use client";

import { useLocale, useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";
import type { HealthBand } from "#/lib/types";
import { cn } from "#/lib/utils";

export type PillTone = "success" | "warning" | "danger" | "neutral" | "info";

/**
 * Tinted surface + tone-coloured text (NOT `*-foreground`, which is the near-black/white meant for
 * a *solid* tone fill and goes invisible on a translucent one). A solid dot makes the tone read
 * instantly in both light + dark. Mirrors the admin `StatusBadge`.
 */
const SURFACE: Record<PillTone, string> = {
    neutral: "bg-inset text-muted-foreground ring-border",
    info: "bg-info-subtle text-info ring-info-border",
    success: "bg-success-subtle text-success ring-success-border",
    warning: "bg-warning-subtle text-warning ring-warning-border",
    danger: "bg-danger-subtle text-danger ring-danger-border",
};

const DOT: Record<PillTone, string> = {
    neutral: "bg-muted-foreground",
    info: "bg-info",
    success: "bg-success",
    warning: "bg-warning",
    danger: "bg-danger",
};

/** Tone-coloured status pill with a dot (shop status, TLS status, plan tier). */
export function StatusPill({ tone, children }: { tone: PillTone; children: React.ReactNode }) {
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-medium text-xs ring-1 ring-inset",
                SURFACE[tone],
            )}
        >
            <span className={cn("size-1.5 shrink-0 rounded-full", DOT[tone])} aria-hidden="true" />
            <span>{children}</span>
        </span>
    );
}

/** The pill's dot on its own, for a status shown inside another control (a row's status select). */
export function ToneDot({ tone, className }: { tone: PillTone; className?: string }) {
    return <span className={cn("size-1.5 shrink-0 rounded-full", DOT[tone], className)} aria-hidden="true" />;
}

/** Map a tenant lifecycle status to a pill tone. */
export function tenantStatusTone(status: string): PillTone {
    if (status === "active") return "success";
    if (status === "suspended") return "warning";
    return "neutral";
}

const BAND_KEYS: Record<HealthBand, "bandHealthy" | "bandWarning" | "bandCritical" | "bandUnknown"> = {
    healthy: "bandHealthy",
    warning: "bandWarning",
    critical: "bandCritical",
    unknown: "bandUnknown",
};

/** Localized band label. */
export function bandLabel(t: ReturnType<typeof useTranslations<"Health">>, band: HealthBand | null | undefined): string {
    return t(BAND_KEYS[band ?? "unknown"]);
}

/** Map a health band to a pill tone (healthy → success, warning → warning, critical → danger, unknown → muted). */
export function healthBandTone(band: string | null | undefined): PillTone {
    if (band === "healthy") return "success";
    if (band === "warning") return "warning";
    if (band === "critical") return "danger";
    return "neutral";
}

/** Map a domain TLS status to a pill tone. */
export function tlsStatusTone(status: string): PillTone {
    if (status === "active") return "success";
    if (status === "failed") return "danger";
    return "warning";
}

/**
 * Health score as it reads in every table: band dot + score, band name for screen readers and on
 * hover (text + colour, never colour alone). A muted "—" until the shop is first scored.
 */
export function HealthScore({ health }: { health: { score: number | null; band: string | null } | null | undefined }) {
    const t = useTranslations("Health");
    const locale = useLocale();
    if (!health) return <span className="text-faint">—</span>;
    const band = (health.band ?? "unknown") as HealthBand;
    const label = bandLabel(t, band);
    return (
        <span className="inline-flex items-center gap-1.5 tabular-nums" title={label}>
            <span className={cn("size-2 shrink-0 rounded-full", DOT[healthBandTone(health.band)])} aria-hidden="true" />
            <span className="font-medium">{health.score === null ? "—" : formatNumber(health.score, locale)}</span>
            <span className="sr-only">{label}</span>
        </span>
    );
}
