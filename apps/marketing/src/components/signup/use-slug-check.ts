import { useEffect, useRef, useState } from "react";

import { type SlugVerdict, readSlugVerdict } from "#/lib/signup/flow";

/** How long the address has to stand still before it is checked. */
const QUIET_MS = 300;

/** `src/app/api/signup/slug/route.ts`, a route handler and so not in the pages' route table. */
const endpoint = (slug: string) => `/api/signup/slug?slug=${encodeURIComponent(slug)}`;

/**
 * Whether the address can be had, asked 300 ms after the last change; an answer for an address that
 * has been typed over is aborted. `verdict` is `null` while unknown, and stays so when the API cannot
 * answer: creating the shop is what decides.
 */
export function useSlugCheck(slug: string): { checking: boolean; verdict: SlugVerdict | null } {
    const [answer, setAnswer] = useState<{ slug: string; verdict: SlugVerdict | null } | null>(null);
    const known = useRef(new Map<string, SlugVerdict>());

    useEffect(() => {
        if (!slug) return;
        const seen = known.current.get(slug);
        if (seen) {
            setAnswer({ slug, verdict: seen });
            return;
        }
        const abort = new AbortController();
        const timer = window.setTimeout(() => {
            fetch(endpoint(slug), { signal: abort.signal })
                .then((response) => response.json())
                .then((body) => {
                    const verdict = readSlugVerdict(body);
                    if (verdict) known.current.set(slug, verdict);
                    setAnswer({ slug, verdict });
                })
                .catch(() => {
                    if (!abort.signal.aborted) setAnswer({ slug, verdict: null });
                });
        }, QUIET_MS);
        return () => {
            window.clearTimeout(timer);
            abort.abort();
        };
    }, [slug]);

    if (!slug) return { checking: false, verdict: null };
    const current = answer?.slug === slug;
    return { checking: !current, verdict: current ? answer.verdict : null };
}
