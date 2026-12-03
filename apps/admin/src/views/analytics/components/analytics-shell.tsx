"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { usePathname } from "#/lib/i18n/navigation";

import type { HeatmapMetric } from "../map/heatmap-scale";

import { reportIdFor } from "./report-chrome";

interface Freshness {
    reportId: string;
    at: string;
}

interface AnalyticsShell {
    /** The report the URL is on (what the body and the toolbar show). */
    committedId: string;
    /** The report the chrome shows: the tab just clicked while its route is still on its way, else `committedId`. */
    shownId: string;
    setPendingReport: (id: string, pending: boolean) => void;
    freshness: Freshness | null;
    setFreshness: (next: Freshness | null) => void;
    /** The map's heatmap metric: its toggle lives in the persistent toolbar, the map reads it. */
    mapMetric: HeatmapMetric;
    setMapMetric: (next: HeatmapMetric) => void;
}

const ShellContext = createContext<AnalyticsShell | null>(null);

/**
 * State the analytics layout's persistent chrome shares with the report pages below it. The
 * layout mounts once for the whole section, so this outlives every tab switch: the clicked tab
 * (optimistic until the route commits), the active report's cache freshness, and the map's metric.
 */
export function AnalyticsShellProvider({ children }: { children: ReactNode }) {
    const committedId = reportIdFor(usePathname());
    const [pending, setPending] = useState<string | null>(null);
    const [freshness, setFreshness] = useState<Freshness | null>(null);
    const [mapMetric, setMapMetric] = useState<HeatmapMetric>("orders");

    const setPendingReport = useCallback((id: string, isPending: boolean) => {
        setPending((current) => {
            if (isPending) return id;
            return current === id ? null : current;
        });
    }, []);

    const value = useMemo<AnalyticsShell>(
        () => ({
            committedId,
            shownId: pending ?? committedId,
            setPendingReport,
            freshness,
            setFreshness,
            mapMetric,
            setMapMetric,
        }),
        [committedId, pending, setPendingReport, freshness, mapMetric],
    );
    return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useAnalyticsShell(): AnalyticsShell {
    const shell = useContext(ShellContext);
    if (shell === null) throw new Error("Analytics chrome hooks need the analytics layout (AnalyticsShellProvider).");
    return shell;
}

/**
 * A report page hands the chrome its cache freshness (`generated_at`), so the persistent title row
 * reads «به‌روزرسانی … پیش» for the report on screen. Cleared when the report unmounts, and tagged
 * with the report it belongs to, so a tab switch never shows the previous report's time.
 */
export function useReportFreshness(generatedAt: string | null | undefined): void {
    const { setFreshness } = useAnalyticsShell();
    const reportId = reportIdFor(usePathname());
    useEffect(() => {
        setFreshness(generatedAt ? { reportId, at: generatedAt } : null);
    }, [setFreshness, reportId, generatedAt]);
    useEffect(() => () => setFreshness(null), [setFreshness]);
}

/** The heatmap metric chosen in the map's toolbar toggle. */
export function useMapMetric(): HeatmapMetric {
    return useAnalyticsShell().mapMetric;
}
