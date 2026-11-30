"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { platformGet } from "#/lib/api-client";
import type {
    InfraContainers,
    InfraDatabase,
    InfraEvents,
    InfraOverview,
    InfraQueuesDetail,
    InfraRange,
    InfraSeriesGroup,
    InfraStorage,
    InfraTenants,
    InfraTimeseries,
    FleetVitals,
    TenantUsage,
    TenantVitals,
    VitalsRange,
} from "#/lib/types";

import { useListQuery } from "./list-query";
import type { Envelope } from "./tenants";

/**
 * Console → Infrastructure query hooks. Live panels poll every 10s, the chart series every 60s
 * (the sampler writes one point per minute). Polling:
 *  - stops while the tab is hidden (TanStack's `refetchIntervalInBackground: false`, driven by
 *    `document.visibilityState`) and refetches once on return;
 *  - stops entirely while the operator pauses auto-refresh;
 *  - backs off exponentially on errors (20s → 40s → … capped at 2 minutes) instead of hammering a
 *    struggling API.
 * The server memoises each payload for 5–10s across every viewer, so several open tabs cost the box
 * one probe per window.
 */

const LIVE_MS = 10_000;
const SERIES_MS = 60_000;
const MAX_BACKOFF_MS = 120_000;

function interval(base: number, paused: boolean) {
    return (query: { state: { fetchFailureCount: number } }) => {
        if (paused) return false;
        const failures = query.state.fetchFailureCount;
        if (failures > 0) return Math.min(base * 2 ** failures, MAX_BACKOFF_MS);
        return base;
    };
}

function live<T>(key: string, path: string, paused: boolean) {
    return {
        queryKey: ["infra", key],
        queryFn: () => platformGet<Envelope<T>>(`infrastructure/${path}`).then((r) => r.data),
        refetchInterval: interval(LIVE_MS, paused),
        refetchIntervalInBackground: false,
        retry: 1,
        staleTime: 5_000,
        placeholderData: keepPreviousData,
    } as const;
}

/** The one snapshot that feeds the header pills and every Overview tile. */
export function useInfraOverview(paused: boolean) {
    return useQuery(live<InfraOverview>("overview", "overview", paused));
}

export function useInfraContainers(paused: boolean) {
    return useQuery(live<InfraContainers>("containers", "containers", paused));
}

export function useInfraDatabase(paused: boolean) {
    return useQuery(live<InfraDatabase>("database", "database", paused));
}

export function useInfraQueues(paused: boolean) {
    return useQuery(live<InfraQueuesDetail>("queues", "queues", paused));
}

export function useInfraStorage(paused: boolean) {
    return useQuery(live<InfraStorage>("storage", "storage", paused));
}

/**
 * Infrastructure → Shops: every shop's resource attribution over `range`. A list keyed by range,
 * so the previous range's rows stay on screen while the next loads. Refreshes every 60s — traffic
 * lands in 5-minute windows and usage hourly, so faster polling would only re-read the same rows.
 */
export function useInfraTenants(range: InfraRange, paused: boolean) {
    return useListQuery({
        queryKey: ["infra", "tenants", range],
        queryFn: () => platformGet<Envelope<InfraTenants>>(`infrastructure/tenants?range=${range}`).then((r) => r.data),
        refetchInterval: interval(SERIES_MS, paused),
        refetchIntervalInBackground: false,
        retry: 1,
        staleTime: 30_000,
    });
}

/** Infrastructure → Overview → Incidents over the chart range (refreshes with the live panels). */
export function useInfraEvents(range: InfraRange, paused: boolean) {
    return useListQuery({
        queryKey: ["infra", "events", range],
        queryFn: () => platformGet<Envelope<InfraEvents>>(`infrastructure/events?range=${range}`).then((r) => r.data),
        refetchInterval: interval(LIVE_MS * 3, paused),
        refetchIntervalInBackground: false,
        retry: 1,
        staleTime: 15_000,
    });
}

/** Shop detail → Usage: one shop's current figures and series over `range` (scoped to the shop). */
export function useTenantUsage(id: number | string, range: InfraRange, paused = false) {
    return useListQuery({
        queryKey: ["tenant-usage", String(id), range],
        queryFn: () => platformGet<Envelope<TenantUsage>>(`tenants/${id}/usage?range=${range}`).then((r) => r.data),
        refetchInterval: interval(SERIES_MS, paused),
        refetchIntervalInBackground: false,
        retry: 1,
        staleTime: 30_000,
        scope: String(id),
    });
}

/** Every series of one tab for one range — one request per tab, never one per chart. */
export function useInfraSeries(group: InfraSeriesGroup, range: InfraRange, paused: boolean) {
    return useQuery({
        queryKey: ["infra", "series", group, range],
        queryFn: () =>
            platformGet<Envelope<InfraTimeseries>>(`infrastructure/timeseries?group=${group}&range=${range}`).then((r) => r.data),
        refetchInterval: interval(SERIES_MS, paused),
        refetchIntervalInBackground: false,
        retry: 1,
        staleTime: 30_000,
        placeholderData: keepPreviousData,
    });
}

/**
 * One shop's Speed tab (real-user Web Vitals over 7 / 28 / 90 days). The figures move with the
 * 15-minute Audience rollup, so a 5-minute stale time is plenty and nothing polls.
 */
export function useTenantVitals(id: number | string, range: VitalsRange) {
    return useListQuery({
        queryKey: ["tenant-vitals", String(id), range],
        queryFn: () => platformGet<Envelope<TenantVitals>>(`tenants/${id}/vitals?range=${range}`).then((r) => r.data),
        staleTime: 5 * 60_000,
        retry: 1,
        scope: String(id),
    });
}

/** Every shop's Core Web Vitals this week vs last (the Shops table's speed column); no polling. */
export function useFleetVitals() {
    return useQuery({
        queryKey: ["infra", "vitals"],
        queryFn: () => platformGet<Envelope<FleetVitals>>("infrastructure/vitals?days=7").then((r) => r.data),
        staleTime: 5 * 60_000,
        retry: 1,
    });
}
