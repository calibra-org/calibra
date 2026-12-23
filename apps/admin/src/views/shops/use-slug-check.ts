"use client";

import { useEffect, useRef, useState } from "react";

import { localSlugReason, readSlugVerdict, type SlugVerdict } from "#/lib/shops/new-shop";

/** How long the address has to stand still before it is checked. */
const QUIET_MS = 300;

/** `src/app/api/shop-slug/route.ts`, a route handler and so not in the pages' route table. */
const endpoint = (slug: string) => `/api/shop-slug?slug=${encodeURIComponent(slug)}`;

/**
 * Whether the address can be had, asked 300 ms after the last change; an answer for an address typed
 * over is aborted, one already known is not asked again. `verdict` is `null` while unknown and when
 * the API cannot answer.
 */
export function useSlugCheck(slug: string): { checking: boolean; verdict: SlugVerdict | null } {
    const [answers, setAnswers] = useState<ReadonlyMap<string, SlugVerdict | null>>(new Map());
    const asked = useRef(new Set<string>());
    const worthAsking = slug !== "" && localSlugReason(slug) === null;

    useEffect(() => {
        if (!worthAsking || asked.current.has(slug)) return;
        const abort = new AbortController();
        const timer = window.setTimeout(() => {
            fetch(endpoint(slug), { signal: abort.signal })
                .then((response) => (response.ok ? response.json() : null))
                .then((body) => {
                    const verdict = readSlugVerdict(body);
                    if (verdict !== null) asked.current.add(slug);
                    setAnswers((known) => new Map(known).set(slug, verdict));
                })
                .catch(() => {
                    if (!abort.signal.aborted) setAnswers((known) => new Map(known).set(slug, null));
                });
        }, QUIET_MS);
        return () => {
            window.clearTimeout(timer);
            abort.abort();
        };
    }, [slug, worthAsking]);

    if (!worthAsking) return { checking: false, verdict: null };
    return { checking: !answers.has(slug), verdict: answers.get(slug) ?? null };
}
