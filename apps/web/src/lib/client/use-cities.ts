"use client";

import { useEffect, useState } from "react";

import { loadCities } from "#/actions/location";
import type { Region } from "#/lib/data";

/** Cities per province, shared by every form on the page (one request per province per visit). */
const cityCache = new Map<number, Region[]>();

/** Provinces whose city list failed to load (the form falls back to a typed city for them). */
const cityFailures = new Set<number>();

/**
 * The cities of a province, loaded once per visit and shared by every form on the page; `[]`
 * when the province has no city list. The list itself lives in a module cache, so the hook only
 * re-renders when a fetch lands.
 */
export function useCities(regionId: number | null): { cities: Region[]; loading: boolean } {
    const [, setVersion] = useState(0);
    useEffect(() => {
        if (!regionId || cityCache.has(regionId) || cityFailures.has(regionId)) return;
        let cancelled = false;
        loadCities(regionId)
            .then((result) => {
                if (result.ok) cityCache.set(regionId, result.data);
                else cityFailures.add(regionId);
            })
            .catch(() => cityFailures.add(regionId))
            .finally(() => {
                if (!cancelled) setVersion((v) => v + 1);
            });
        return () => {
            cancelled = true;
        };
    }, [regionId]);
    if (!regionId) return { cities: [], loading: false };
    const cities = cityCache.get(regionId);
    return { cities: cities ?? [], loading: cities === undefined && !cityFailures.has(regionId) };
}
