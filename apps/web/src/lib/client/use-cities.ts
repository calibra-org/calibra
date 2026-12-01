"use client";

import { useLocale } from "next-intl";
import { useEffect, useState } from "react";

import type { Region } from "#/lib/data";

import { bffUrl, fetchBff } from "./bff";

/**
 * Cities per province and locale, shared by every form on the page (one request per province per
 * visit). A module cache rather than the query cache: the default template uses this hook too and
 * mounts no query client.
 */
const cityCache = new Map<string, Region[]>();

/** Requests in flight, so two forms asking for the same province share one GET. */
const inFlight = new Map<string, Promise<void>>();

/** Provinces whose city list failed to load (the form falls back to a typed city for them). */
const cityFailures = new Set<string>();

/**
 * The cities of a province through `GET /api/regions/{id}/cities` (which the browser may also keep
 * for a day), loaded once per visit and shared by every form on the page; `[]` when the province has
 * no city list. The list lives in a module cache, so the hook only re-renders when a fetch lands.
 */
export function useCities(regionId: number | null): { cities: Region[]; loading: boolean } {
    const locale = useLocale();
    const [, setVersion] = useState(0);
    const key = regionId ? `${locale}:${regionId}` : null;
    useEffect(() => {
        if (!regionId || !key || cityCache.has(key) || cityFailures.has(key)) return;
        let cancelled = false;
        let request = inFlight.get(key);
        if (!request) {
            request = fetchBff<Region[]>(bffUrl(`/api/regions/${regionId}/cities`, locale))
                .then((cities) => void cityCache.set(key, cities))
                .catch(() => void cityFailures.add(key))
                .finally(() => inFlight.delete(key));
            inFlight.set(key, request);
        }
        void request.then(() => {
            if (!cancelled) setVersion((v) => v + 1);
        });
        return () => {
            cancelled = true;
        };
    }, [key, locale, regionId]);
    if (!key) return { cities: [], loading: false };
    const cities = cityCache.get(key);
    return { cities: cities ?? [], loading: cities === undefined && !cityFailures.has(key) };
}
